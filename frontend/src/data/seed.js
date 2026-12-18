export const seedState = {
  festival: {
    title: 'University Technology Festival',
    firstDate: '2027-04-20',
    clock: '2027-04-13T00:00',
    datesLocked: true,
    profileId: 'P20',
  },
  users: [
    { id: 'u-admin', name: 'Ayesha Rahman', email: 'admin@utf.edu.pk', password: 'festival123', role: 'Admin', university: 'University Technology Festival', division: '' },
    { id: 'u-org-1', name: 'Hamza Siddiqui', email: 'hamza@utf.edu.pk', password: 'festival123', role: 'Organizer', university: 'National University of Sciences', division: '' },
    { id: 'u-org-2', name: 'Sana Malik', email: 'sana@utf.edu.pk', password: 'festival123', role: 'Organizer', university: 'Lahore Institute of Technology', division: '' },
    { id: 'u-judge', name: 'Dr. Omar Farooq', email: 'judge@utf.edu.pk', password: 'festival123', role: 'Judge', university: 'University Technology Festival', division: '' },
    { id: 'u-participant', name: 'Maham Ali', email: 'maham@student.edu.pk', password: 'festival123', role: 'Participant', university: 'University of Lahore', division: 'B' },
  ],
  events: [
    { id: 'e-001', code: 'AI101', title: 'Applied AI Studio', description: 'A practical workshop on turning machine-learning ideas into reliable prototypes. Participants will explore model evaluation, prompt design and responsible deployment.', format: 'Workshop', capacity: 18, fee: 2500, opening: '2027-04-12T20:00', closing: '2027-04-13T08:00', ownerId: 'u-org-1', published: true },
    { id: 'e-002', code: 'CYB204', title: 'Capture the Flag: Campus Edition', description: 'A collaborative security challenge built around web, cryptography and digital forensics puzzles. Teams work through progressive challenges in a supervised environment.', format: 'Competition', capacity: 22, fee: 0, opening: '2027-04-12T08:00', closing: '2027-04-12T18:00', ownerId: 'u-org-2', published: true },
    { id: 'e-003', code: 'ROB110', title: 'Robotics for Real Places', description: 'Design a small autonomous system for a campus-scale challenge. This hands-on session covers sensors, control loops and rapid prototyping.', format: 'Workshop', capacity: 16, fee: 1800, opening: '2027-04-13T12:00', closing: '2027-04-14T17:00', ownerId: 'u-org-1', published: true },
    { id: 'e-004', code: 'DAT320', title: 'Data for Good Challenge', description: 'Teams transform a public-interest dataset into a clear, evidence-led product concept. Judging considers insight, usability and responsible data practice.', format: 'Competition', capacity: 20, fee: 1200, opening: '2027-04-14T09:00', closing: '2027-04-15T15:00', ownerId: 'u-org-2', published: true },
    { id: 'e-005', code: 'UX205', title: 'Designing for Everyone', description: 'A focused introduction to inclusive interface design, accessibility testing and practical ways to bring users into the design process.', format: 'Workshop', capacity: 14, fee: 2500, opening: '2027-04-14T10:00', closing: '2027-04-16T14:00', ownerId: 'u-org-2', published: true },
    { id: 'e-006', code: 'IOT330', title: 'Connected Campus Sprint', description: 'Build and pitch a connected-device concept for a more useful, sustainable campus. Teams will map a problem, prototype a flow and present their solution.', format: 'Competition', capacity: 22, fee: 3000, opening: '2027-04-15T08:00', closing: '2027-04-17T17:00', ownerId: 'u-org-1', published: true },
    { id: 'e-007', code: 'WEB150', title: 'The Modern Web: From Idea to Interface', description: 'Explore the fundamentals of building fast, accessible web experiences, from component structure to thoughtful interaction details.', format: 'Workshop', capacity: 20, fee: 1500, opening: '2027-04-16T09:00', closing: '2027-04-18T12:00', ownerId: 'u-org-1', published: true },
    { id: 'e-008', code: 'CLD410', title: 'Cloud Architecture Lab', description: 'An advanced, guided architecture exercise covering resilient services, observability and deployment trade-offs.', format: 'Workshop', capacity: 12, fee: 2500, opening: '2027-04-17T09:00', closing: '2027-04-19T12:00', ownerId: 'u-org-2', published: true },
    { id: 'e-009', code: 'MOB220', title: 'Mobile Product Jam', description: 'A short team sprint to prototype a mobile product concept and communicate its value with a working interaction.', format: 'Competition', capacity: 18, fee: 1000, opening: '2027-04-18T09:00', closing: '2027-04-19T17:00', ownerId: 'u-org-2', published: true },
    { id: 'e-010', code: 'DSN099', title: 'Prototype Clinic', description: 'Draft event for the organizer workspace. This record is not visible in public listings.', format: 'Workshop', capacity: 10, fee: 1000, opening: '2027-04-18T10:00', closing: '2027-04-19T16:00', ownerId: 'u-org-1', published: false },
  ],
  registrations: [],
}
