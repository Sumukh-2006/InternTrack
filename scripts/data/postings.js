// Extra sample postings, so search and matching have a realistic range of roles to choose from.
// [recruiter, title, description, mode, stipend, openings, min CGPA, departments, skills]
// Skills are "Name:minimum level"; a trailing ? means preferred rather than mandatory.
const G = 'sarah.recruiter@google.com';
const M = 'alex.talent@microsoft.com';
const A = 'priya.hr@amazon.com';
const D = 'rahul.recruiter@adobe.com';
const C = 'kavya.hr@cisco.com';
const COMPANY = { [G]: 'Google', [M]: 'Microsoft', [A]: 'Amazon', [D]: 'Adobe', [C]: 'Cisco Systems' };
const LOCATION = { [G]: 'Bengaluru, India', [M]: 'Hyderabad, India', [A]: 'Bengaluru, India', [D]: 'Noida, India', [C]: 'Bengaluru, India' };

const ROWS = [
  [G, 'Android App Development Intern', 'Build features for Google apps used on billions of phones. You will write Java code, polish touch interactions and cut battery use on low-cost devices.', 'hybrid', 95000, 2, 7.5, 'CSE ISE AIML', 'Java:3 Data Structures & Algorithms:3 REST APIs:2?'],
  [G, 'Site Reliability Engineering Intern', 'Keep large production services healthy. Automate incident response, build alerting and dashboards, and run failure drills on container clusters.', 'on-site', 100000, 2, 8, 'CSE ISE', 'Linux:3 Kubernetes:3 Python:2? CI/CD:2?'],
  [G, 'Computer Vision Research Intern', 'Train neural networks that detect objects and read text in photographs and video, then measure their accuracy on difficult scenes.', 'hybrid', 105000, 1, 8.5, 'CSE AIML ECE', 'Computer Vision:4 Deep Learning:3 PyTorch:3 Python:3?'],
  [G, 'Search Quality Data Analyst Intern', 'Study how people use Search. Write SQL over very large tables, design A/B experiments and explain trends to product teams with clear charts.', 'hybrid', 80000, 2, 7.5, 'CSE ISE AIML', 'SQL:4 Python:3 Machine Learning:2?'],
  [G, 'Compiler and Runtime Engineering Intern', 'Improve how a language compiler turns source code into fast machine instructions, and reduce garbage collection pauses in the runtime.', 'on-site', 110000, 1, 8.5, 'CSE', 'C++:4 Go:2? Data Structures & Algorithms:4'],
  [G, 'Accessibility Engineering Intern', 'Make web products usable for people who are blind or cannot use a mouse, through screen reader support, keyboard navigation and colour contrast.', 'remote', 80000, 1, 7, 'CSE ISE AIML', 'JavaScript:3 React:2?'],
  [G, 'Speech and Language Intern', 'Work on models that transcribe spoken Indian languages and translate between them, including collecting and cleaning audio datasets.', 'hybrid', 100000, 2, 8, 'CSE AIML', 'NLP:3 Python:3 Deep Learning:3?'],

  [M, 'Cloud Security Intern', 'Find weaknesses in Azure services before attackers do. Review access policies, simulate intrusions and write detections for suspicious sign-ins.', 'hybrid', 90000, 2, 7.5, 'CSE ISE ECE', 'Cybersecurity:3 Network Protocols:2 Python:2?'],
  [M, 'Database Engine Intern', 'Work inside SQL Server on query planning, indexing and transaction logging, so that complex reports finish sooner without losing data on a crash.', 'on-site', 95000, 1, 8, 'CSE ISE', 'C++:3 SQL:4 PostgreSQL:2?'],
  [M, 'Game Development Intern (Xbox)', 'Prototype gameplay, physics and multiplayer sessions for console titles, and profile rendering to hold a steady frame rate.', 'on-site', 85000, 2, 7, 'CSE ISE AIML', 'C++:4 Data Structures & Algorithms:3'],
  [M, 'Developer Tools Intern (VS Code)', 'Create editor extensions and debugging features that help programmers write code faster. Most work is open source on GitHub.', 'remote', 90000, 2, 7.5, 'CSE ISE AIML', 'TypeScript:4 Node.js:3'],
  [M, 'Conversational AI Intern', 'Build chat assistants on top of large language models: retrieve company documents, ground the answers and test for wrong or harmful replies.', 'hybrid', 105000, 2, 8, 'CSE AIML', 'NLP:3 Python:4 REST APIs:2?'],
  [M, 'Quality Engineering Intern', 'Design automated tests for Office web apps, track down flaky builds and stop regressions from reaching customers.', 'hybrid', 65000, 3, 6.5, 'CSE ISE ECE AIML', 'JavaScript:2 CI/CD:2 Java:2?'],
  [M, 'Program Management Intern', 'Interview customers, write feature specifications, set priorities with engineers and designers, and follow a release from idea to launch.', 'hybrid', 75000, 2, 7, 'CSE ISE ECE AIML', 'SQL:1'],

  [A, 'Robotics Software Intern (Warehouse Automation)', 'Program the mobile robots that move shelves in fulfilment centres: path planning, sensor fusion and safe behaviour around people.', 'on-site', 90000, 2, 7.5, 'CSE ECE AIML', 'C++:3 Python:3 Linux:2?'],
  [A, 'Data Engineering Intern', 'Build pipelines that load, clean and combine billions of order events each day, so analysts always have fresh and trustworthy tables.', 'hybrid', 85000, 2, 7.5, 'CSE ISE AIML', 'SQL:4 Python:3 AWS:2?'],
  [A, 'Payments Backend Intern', 'Work on the service that charges customers and pays sellers. Handle retries without double charging, and reconcile ledgers with banks.', 'on-site', 95000, 2, 8, 'CSE ISE', 'Java:4 Microservices:3 REST APIs:3 Redis:2?'],
  [A, 'Personalisation and Recommendations Intern', 'Decide which products each shopper sees next. Train ranking models on browsing history and test them with live traffic.', 'hybrid', 100000, 2, 8, 'CSE AIML', 'Machine Learning:4 Python:4 SQL:3?'],
  [A, 'Supply Chain Forecasting Intern', 'Predict how much stock each city will need during festivals, using historical sales, weather and holidays.', 'hybrid', 80000, 2, 7.5, 'CSE AIML ISE', 'Machine Learning:3 Python:3 SQL:3?'],
  [A, 'Alexa Embedded Devices Intern', 'Write firmware for smart speakers, covering microphones, power management and wireless connectivity on small processors.', 'on-site', 85000, 2, 7, 'ECE CSE', 'C++:3 Linux:3'],
  [A, 'Cloud Support Engineering Intern', 'Help customers troubleshoot AWS outages and slow applications, and turn the answers into guides and scripts.', 'remote', 55000, 4, 6.5, 'CSE ISE ECE AIML', 'AWS:2 Linux:2 Network Protocols:2?'],

  [D, 'UI/UX Engineering Intern', 'Turn Figma designs into polished, animated interfaces, and build a shared component library so every Adobe product feels consistent.', 'hybrid', 80000, 2, 7, 'CSE ISE AIML', 'React:3 Tailwind CSS:3 TypeScript:2?'],
  [D, 'Generative Imaging Research Intern', 'Explore diffusion models that create and edit pictures from a written prompt, with a focus on quality and artist control.', 'hybrid', 105000, 1, 8.5, 'CSE AIML', 'Deep Learning:4 PyTorch:4 Computer Vision:3'],
  [D, 'Video Processing Intern (Premiere Pro)', 'Speed up video decoding, effects and export for film editors by using graphics hardware and parallel code.', 'on-site', 90000, 1, 8, 'CSE ECE', 'C++:4 Linux:2?'],
  [D, 'Document Intelligence Intern (Acrobat)', 'Teach software to understand PDFs: pull out tables, summarise long contracts and answer questions about a file.', 'hybrid', 95000, 2, 8, 'CSE AIML ISE', 'NLP:4 Python:3 Machine Learning:3?'],
  [D, 'Full Stack Intern (Adobe Express)', 'Own small features end to end, from the browser editor to the Node.js services and MongoDB collections behind it.', 'remote', 85000, 3, 7, 'CSE ISE AIML', 'React:3 Node.js:3 MongoDB:2 Express:2?'],
  [D, 'Marketing Analytics Intern', 'Measure which campaigns bring in subscribers, build dashboards for the marketing team and predict who is likely to cancel.', 'hybrid', 60000, 2, 7, 'CSE ISE AIML', 'SQL:3 Python:2 Machine Learning:2?'],
  [D, 'API Platform Intern', 'Design public web APIs that outside developers rely on, including GraphQL schemas, rate limits, versioning and documentation.', 'remote', 80000, 2, 7.5, 'CSE ISE', 'GraphQL:3 REST APIs:4 Node.js:3'],

  [C, 'Network Security Intern', 'Develop firewall rules and intrusion detection that spot malware in encrypted traffic without slowing the connection.', 'on-site', 75000, 2, 7.5, 'ECE CSE ISE', 'Cybersecurity:4 Network Protocols:4 Python:2?'],
  [C, 'Wireless Systems Intern (5G and Wi-Fi)', 'Test radio performance, analyse interference between access points and tune antennas for crowded stadiums and campuses.', 'on-site', 70000, 2, 7, 'ECE', 'Network Protocols:3 Python:2?'],
  [C, 'Network Automation Intern', 'Replace manual router configuration with scripts and version-controlled templates, and check changes before they go live.', 'hybrid', 70000, 3, 7, 'ECE CSE ISE', 'Python:3 Network Protocols:3 CI/CD:2?'],
  [C, 'Webex Real-Time Media Intern', 'Improve the sound and picture of online meetings on poor connections: echo cancellation, jitter buffers and adaptive bitrate.', 'hybrid', 80000, 2, 7.5, 'ECE CSE', 'C++:3 Network Protocols:3'],
  [C, 'ASIC Design Verification Intern', 'Check switch chips before manufacture by writing simulation testbenches, measuring coverage and debugging waveforms.', 'on-site', 80000, 2, 7.5, 'ECE', 'C++:2 Python:2?'],
  [C, 'IoT Solutions Intern', 'Connect factory sensors to the cloud through small gateways, and raise an alert when a machine is about to break down.', 'hybrid', 65000, 2, 6.5, 'ECE CSE', 'Python:3 Linux:2 Docker:2?'],
  [C, 'Internal Tools Web Intern', 'Build simple websites that Cisco employees use every day to book labs, request equipment and track approvals.', 'hybrid', 55000, 3, 6.5, 'CSE ISE ECE AIML', 'JavaScript:2 Express:2 PostgreSQL:2'],
];

const parseSkills = (text) => [...text.matchAll(/(\S.*?):(\d)(\??)(?:\s|$)/g)]
  .map(([, name, level, preferred]) => ({ name, minLevel: Number(level), mandatory: !preferred }));

module.exports = ROWS.map(([recruiter, title, description, mode, stipend, openings, minCgpa, departments, skills], i) => ({
  company: COMPANY[recruiter],
  recruiter, title, description, mode, stipend, openings, minCgpa,
  location: LOCATION[recruiter],
  deadlineDays: 60 + (i * 11) % 120, // well outside the "closing soon" window
  startDays: 190 + (i * 7) % 60,
  durationWeeks: 8 + (i % 3) * 4,
  eligibleDepts: departments.split(' '),
  skills: parseSkills(skills),
}));
