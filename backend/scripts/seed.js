require('dotenv').config()

const bcrypt = require('bcryptjs')
const connectDB = require('../Connection')
const Event = require('../Models/Event')
const Festival = require('../Models/Festival')
const User = require('../Models/User')
const { normalizeEmail, validEmail } = require('../utils/festivalRules')

const requiredSeedUsers = [
  { key: 'ADMIN', role: 'Admin', university: 'University Technology Festival', division: '' },
  { key: 'ORGANIZER_1', role: 'Organizer', university: 'National University of Sciences', division: '' },
  { key: 'ORGANIZER_2', role: 'Organizer', university: 'Lahore Institute of Technology', division: '' },
]
const seedJudges = [1, 2, 3].map((number) => ({
  key: `JUDGE${number}`, role: 'Judge', university: 'University Technology Festival', division: '',
}))
const seedParticipant = { key: 'PARTICIPANT', role: 'Participant', university: 'University of Lahore', division: 'B' }

const seedEvents = [
  { code: 'AI101', title: 'Applied AI Studio', description: 'A practical workshop on turning machine-learning ideas into reliable prototypes. Participants explore model evaluation, prompt design and responsible deployment.', format: 'Workshop', capacity: 18, fee: 2500, opening: '2027-04-12T20:00', closing: '2027-04-13T08:00', published: true, owner: 'ORGANIZER_1' },
  { code: 'CYB204', title: 'Capture the Flag: Campus Edition', description: 'A collaborative security challenge built around web, cryptography and digital forensics puzzles.', format: 'Competition', capacity: 22, fee: 0, opening: '2027-04-12T08:00', closing: '2027-04-12T18:00', published: true, owner: 'ORGANIZER_2' },
  { code: 'ROB110', title: 'Robotics for Real Places', description: 'Design a small autonomous system for a campus-scale challenge with sensors, control loops and rapid prototyping.', format: 'Workshop', capacity: 16, fee: 1800, opening: '2027-04-13T12:00', closing: '2027-04-14T17:00', published: true, owner: 'ORGANIZER_1' },
  { code: 'DAT320', title: 'Data for Good Challenge', description: 'Teams transform a public-interest dataset into a clear, evidence-led product concept.', format: 'Competition', capacity: 20, fee: 1200, opening: '2027-04-14T09:00', closing: '2027-04-15T15:00', published: true, owner: 'ORGANIZER_2' },
  { code: 'UX205', title: 'Designing for Everyone', description: 'An introduction to inclusive interface design, accessibility testing and user-centred design.', format: 'Workshop', capacity: 14, fee: 2500, opening: '2027-04-14T10:00', closing: '2027-04-16T14:00', published: true, owner: 'ORGANIZER_2' },
  { code: 'IOT330', title: 'Connected Campus Sprint', description: 'Build and pitch a connected-device concept for a more useful, sustainable campus.', format: 'Competition', capacity: 22, fee: 3000, opening: '2027-04-15T08:00', closing: '2027-04-17T17:00', published: true, owner: 'ORGANIZER_1' },
  { code: 'WEB150', title: 'The Modern Web: From Idea to Interface', description: 'Explore the fundamentals of building fast, accessible web experiences.', format: 'Workshop', capacity: 20, fee: 1500, opening: '2027-04-16T09:00', closing: '2027-04-18T12:00', published: true, owner: 'ORGANIZER_1' },
  { code: 'CLD410', title: 'Cloud Architecture Lab', description: 'A guided architecture exercise covering resilient services, observability and deployment trade-offs.', format: 'Workshop', capacity: 12, fee: 2500, opening: '2027-04-17T09:00', closing: '2027-04-19T12:00', published: true, owner: 'ORGANIZER_2' },
  { code: 'MOB220', title: 'Mobile Product Jam', description: 'Prototype a mobile product concept and present its core interaction as a team.', format: 'Competition', capacity: 18, fee: 1000, opening: '2027-04-18T09:00', closing: '2027-04-19T17:00', published: true, owner: 'ORGANIZER_2' },
  { code: 'DSN099', title: 'Prototype Clinic', description: 'An unpublished draft for the organizer workspace.', format: 'Workshop', capacity: 10, fee: 1000, opening: '2027-04-18T10:00', closing: '2027-04-19T16:00', published: false, owner: 'ORGANIZER_1' },
]

function readSeedUser(config, required) {
  const name = process.env[`SEED_${config.key}_NAME`]
  const email = normalizeEmail(process.env[`SEED_${config.key}_EMAIL`])
  const password = process.env[`SEED_${config.key}_PASSWORD`]
  if (!name || !validEmail(email) || !password) {
    if (required) throw new Error(`Set SEED_${config.key}_NAME, SEED_${config.key}_EMAIL and SEED_${config.key}_PASSWORD in your local environment.`)
    return null
  }
  return { name: name.trim(), email, password, role: config.role, university: config.university, division: config.division }
}

async function seedUser(config, required = true) {
  const values = readSeedUser(config, required)
  if (!values) return null
  const existing = await User.findOne({ email: values.email })
  if (existing) {
    if (existing.role !== values.role) throw new Error(`The account ${values.email} exists with a different role.`)
    return existing
  }
  const passwordHash = await bcrypt.hash(values.password, 12)
  return User.create({ ...values, password: passwordHash })
}

async function seed() {
  await connectDB()
  try {
    const admin = await seedUser(requiredSeedUsers[0])
    const organizerOne = await seedUser(requiredSeedUsers[1])
    const organizerTwo = await seedUser(requiredSeedUsers[2])
    const judges = []
    for (const judgeConfig of seedJudges) judges.push(await seedUser(judgeConfig))
    const participant = await seedUser(seedParticipant)
    const owners = { ORGANIZER_1: organizerOne, ORGANIZER_2: organizerTwo }

    await Festival.updateOne(
      { profileId: 'P20' },
      { $setOnInsert: { title: 'University Technology Festival', firstDate: '2027-04-20', clock: '2027-04-14T10:00', datesLocked: true } },
      { upsert: true, runValidators: true }
    )

    for (const value of seedEvents) {
      const owner = owners[value.owner]
      await Event.updateOne(
        { code: value.code },
        { $setOnInsert: {
          code: value.code,
          title: value.title,
          description: value.description,
          format: value.format,
          capacity: value.capacity,
          fee: value.fee,
          opening: value.opening,
          closing: value.closing,
          published: value.published,
          registeredCount: 0,
          ownerId: owner._id,
        } },
        { upsert: true, runValidators: true }
      )
    }

    console.log(`Festival seed complete. Admin: ${admin.email}; organizers: ${organizerOne.email}, ${organizerTwo.email}; participant: ${participant.email}; judges: ${judges.map((judge) => judge.email).join(', ')}.`)
  } finally {
    const mongoose = require('mongoose')
    await mongoose.disconnect()
  }
}

seed().catch((error) => {
  console.error('Festival seed failed:', error.message)
  process.exitCode = 1
})
