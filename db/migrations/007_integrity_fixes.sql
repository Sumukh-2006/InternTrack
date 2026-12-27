-- ============================================================================
-- InternTrack - Integrity Fixes (007_integrity_fixes.sql)
-- Safe to run on a live database, and safe to run twice: no table data is removed.
-- Replaces the 003/004 versions of mv_skill_demand, sp_advance_stage and sp_expire_offers.
-- ============================================================================

BEGIN;

-- 1. Joining an existing company needs placement cell approval.
--    Existing recruiters stay approved; registration sets FALSE explicitly.
ALTER TABLE recruiter ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Count demand from open postings only
DROP MATERIALIZED VIEW IF EXISTS mv_skill_demand;
CREATE MATERIALIZED VIEW mv_skill_demand AS
SELECT 
    sk.skill_id,
    sk.name AS skill_name,
    sk.category AS skill_category,
    COUNT(p.posting_id) AS demand_postings_count,
    COUNT(CASE WHEN p.posting_id IS NOT NULL AND ps.is_mandatory = TRUE THEN 1 END) AS mandatory_demand_count,
    COUNT(CASE WHEN p.posting_id IS NOT NULL AND ps.is_mandatory = FALSE THEN 1 END) AS preferred_demand_count,
    ROUND(COALESCE(AVG(ps.min_level) FILTER (WHERE p.posting_id IS NOT NULL), 0), 2) AS avg_required_proficiency,
    CURRENT_TIMESTAMP AS last_refreshed_at
FROM skill sk
LEFT JOIN posting_skill ps ON sk.skill_id = ps.skill_id
LEFT JOIN internship_posting p ON ps.posting_id = p.posting_id AND p.status = 'open'
GROUP BY sk.skill_id, sk.name, sk.category
ORDER BY demand_postings_count DESC;

-- Unique index required for REFRESH MATERIALIZED VIEW CONCURRENTLY
CREATE UNIQUE INDEX idx_mv_skill_demand_id ON mv_skill_demand (skill_id);

-- 3. Stage changes: no offerless 'Offered', no recruiter-side 'Accepted'
CREATE OR REPLACE PROCEDURE sp_advance_stage(
    p_application_id INT,
    p_new_stage application_stage,
    p_actor_id INT,
    p_reason TEXT DEFAULT 'Standard recruitment pipeline advancement'
)
LANGUAGE plpgsql AS $$
DECLARE
    v_current_stage application_stage;
    v_is_legal_transition BOOLEAN := FALSE;
BEGIN
    -- Lock the offer before the application: the same order sp_accept_offer uses
    PERFORM 1 FROM offer WHERE application_id = p_application_id FOR UPDATE;

    SELECT current_stage INTO v_current_stage
    FROM application
    WHERE application_id = p_application_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application ID % not found.', p_application_id;
    END IF;

    -- Acceptance needs the student's consent and a seat, so only sp_accept_offer may do it
    IF v_current_stage = 'Offered' AND p_new_stage = 'Accepted' THEN
        RAISE EXCEPTION 'Only the student can accept an offer.';
    END IF;

    -- State machine legal transition checks
    IF v_current_stage = p_new_stage THEN
        RETURN; -- No change needed
    END IF;

    IF v_current_stage = 'Applied' AND p_new_stage IN ('Shortlisted', 'Rejected', 'Withdrawn') THEN
        v_is_legal_transition := TRUE;
    ELSIF v_current_stage = 'Shortlisted' AND p_new_stage IN ('Interview', 'Offered', 'Rejected', 'Withdrawn') THEN
        v_is_legal_transition := TRUE;
    ELSIF v_current_stage = 'Interview' AND p_new_stage IN ('Offered', 'Rejected', 'Withdrawn', 'Interview') THEN
        v_is_legal_transition := TRUE;
    ELSIF v_current_stage = 'Offered' AND p_new_stage IN ('Rejected', 'Withdrawn') THEN
        v_is_legal_transition := TRUE;
    ELSIF p_new_stage = 'Withdrawn' THEN
        -- Candidate or admin may withdraw anytime prior to final acceptance
        IF v_current_stage <> 'Accepted' THEN
            v_is_legal_transition := TRUE;
        END IF;
    END IF;

    IF NOT v_is_legal_transition THEN
        RAISE EXCEPTION 'Illegal stage transition: Cannot advance from % to % directly.', v_current_stage, p_new_stage;
    END IF;

    -- 'Offered' without an offer row would leave the candidate with nothing to accept
    IF p_new_stage = 'Offered' AND NOT EXISTS (
        SELECT 1 FROM offer WHERE application_id = p_application_id AND status = 'pending'
    ) THEN
        RAISE EXCEPTION 'Cannot move to Offered without an offer. Issue one from the Offers page.';
    END IF;

    -- Record the real actor in the stage history written by trg_app_stage_audit
    PERFORM set_config('interntrack.current_user_id', p_actor_id::TEXT, TRUE);

    -- Update stage (trigger trg_app_stage_audit will automatically create stage history record)
    UPDATE application
    SET current_stage = p_new_stage,
        withdrawn_at = CASE WHEN p_new_stage = 'Withdrawn' THEN CURRENT_TIMESTAMP ELSE withdrawn_at END,
        updated_at = CURRENT_TIMESTAMP
    WHERE application_id = p_application_id;

    -- A closed application must not leave an offer that can still be accepted
    IF p_new_stage IN ('Rejected', 'Withdrawn') THEN
        UPDATE offer
        SET status = 'declined', responded_at = CURRENT_TIMESTAMP
        WHERE application_id = p_application_id AND status = 'pending';
    END IF;

    -- Record audit log
    INSERT INTO audit_log (action, entity, entity_id, actor_id, details)
    VALUES (
        'STAGE_CHANGED',
        'application',
        p_application_id,
        p_actor_id,
        json_build_object('from_stage', v_current_stage, 'to_stage', p_new_stage, 'reason', p_reason)
    );
END;
$$;

-- 4. Student withdraws their own application
CREATE OR REPLACE PROCEDURE sp_withdraw_application(
    p_application_id INT,
    p_student_id INT
)
LANGUAGE plpgsql AS $$
DECLARE
    v_user_id INT;
BEGIN
    -- Student first, matching sp_accept_offer, so the two cannot deadlock
    SELECT user_id INTO v_user_id FROM student WHERE student_id = p_student_id FOR UPDATE;

    IF NOT EXISTS (
        SELECT 1 FROM application
        WHERE application_id = p_application_id AND student_id = p_student_id
    ) THEN
        RAISE EXCEPTION 'Application not found for this student.';
    END IF;

    CALL sp_advance_stage(p_application_id, 'Withdrawn', v_user_id, 'Student withdrew the application');

    -- Free the interview slots the student no longer needs
    UPDATE interview SET status = 'cancelled'
    WHERE application_id = p_application_id AND status = 'scheduled';
END;
$$;

-- 5. Student declines a pending offer (an accepted offer cannot be declined)
CREATE OR REPLACE PROCEDURE sp_decline_offer(
    p_offer_id INT,
    p_student_id INT
)
LANGUAGE plpgsql AS $$
DECLARE
    v_user_id INT;
    v_application_id INT;
    v_status offer_status;
BEGIN
    SELECT user_id INTO v_user_id FROM student WHERE student_id = p_student_id FOR UPDATE;

    SELECT o.application_id, o.status INTO v_application_id, v_status
    FROM offer o
    JOIN application a ON a.application_id = o.application_id
    WHERE o.offer_id = p_offer_id AND a.student_id = p_student_id
    FOR UPDATE OF o;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Offer not found for this student.';
    END IF;
    IF v_status <> 'pending' THEN
        RAISE EXCEPTION 'Offer is no longer pending (current status: %).', v_status;
    END IF;

    -- Also marks the offer as declined
    CALL sp_advance_stage(v_application_id, 'Rejected', v_user_id, 'Student declined the offer');
END;
$$;

-- 6. Expire stale offers and return candidates to Interview, so a new offer can be issued
CREATE OR REPLACE PROCEDURE sp_expire_offers()
LANGUAGE plpgsql AS $$
DECLARE
    v_app_ids INT[];
BEGIN
    WITH stale AS (
        SELECT offer_id FROM offer
        WHERE status = 'pending' AND expires_at < CURRENT_TIMESTAMP
        FOR UPDATE SKIP LOCKED
    ), expired AS (
        UPDATE offer o SET status = 'expired'
        FROM stale WHERE o.offer_id = stale.offer_id
        RETURNING o.application_id
    )
    SELECT array_agg(application_id) INTO v_app_ids FROM expired;

    IF v_app_ids IS NOT NULL THEN
        UPDATE application SET current_stage = 'Interview'
        WHERE application_id = ANY(v_app_ids) AND current_stage = 'Offered';

        INSERT INTO audit_log (action, entity, entity_id, actor_id, details)
        VALUES (
            'OFFERS_AUTO_EXPIRED', 'offer', NULL, NULL,
            json_build_object('expired_count', cardinality(v_app_ids), 'application_ids', v_app_ids)
        );
    END IF;
END;
$$;

COMMIT;
