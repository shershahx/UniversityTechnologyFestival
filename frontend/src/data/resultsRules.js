// Evaluation averages and ranking, mirroring backend/utils/resultsRules.js.
// Evaluation averages, weighted totals and ranking for Task 3 (P20).

export const CRITERIA = ['design', 'execution', 'impact']
export const WEIGHTS = { design: 0.2, execution: 0.45, impact: 0.35 }

export function round2HalfUp(value) {
  return Math.floor(value * 100 + 0.5 + 1e-9) / 100
}

// Average the three current judge submissions per criterion. A certified
// score from an accepted appeal replaces the disputed average.
export function criterionAverages(submissions, overrides = {}) {
  const averages = {}
  for (const criterion of CRITERIA) {
    if (overrides[criterion] !== undefined && overrides[criterion] !== null) {
      averages[criterion] = overrides[criterion]
    } else {
      const sum = submissions.reduce((total, item) => total + item.scores[criterion], 0)
      averages[criterion] = submissions.length ? sum / submissions.length : 0
    }
  }
  return averages
}

export function totalScore(averages) {
  return CRITERIA.reduce((total, criterion) => total + averages[criterion] * WEIGHTS[criterion], 0)
}

// Rank by descending unrounded total, then higher unrounded Execution
// average, then earlier original entry submission order. Consecutive ranks
// from one; displayed scores rounded to two decimals, halves up.
export function rankTeams(teams) {
  const ranked = teams.map((team) => {
    const total = totalScore(team.averages)
    return { ...team, total }
  })
  ranked.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total
    if (b.averages.execution !== a.averages.execution) {
      return b.averages.execution - a.averages.execution
    }
    return a.sequence - b.sequence
  })
  return ranked.map((team, index) => ({
    entryId: team.entryId,
    teamName: team.teamName,
    captainId: team.captainId,
    memberIds: team.memberIds,
    rank: index + 1,
    averages: {
      design: round2HalfUp(team.averages.design),
      execution: round2HalfUp(team.averages.execution),
      impact: round2HalfUp(team.averages.impact),
    },
    total: round2HalfUp(team.total),
  }))
}

