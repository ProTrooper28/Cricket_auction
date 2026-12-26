import { SAMPLE_PLAYERS } from '../shared/catalog';
import { simulateMatch } from '../shared/simulation';
import type { Pitch, Player, SimTeam, SquadFormat } from '../shared/types';

function teamFrom(prefix: string, players: Player[]): SimTeam {
  return { id: prefix, name: `Team ${prefix}`, shortName: prefix, color: 'green', players };
}

function pickSquad(start: number, size: number, strong: boolean): Player[] {
  const sorted = [...SAMPLE_PLAYERS].sort((a, b) => b.overall - a.overall);
  const pool = strong ? sorted.slice(0, 60) : sorted.slice(-90);
  const req: Record<string, number> = size === 5 ? { BAT: 2, BOWL: 1, AR: 1, WK: 1 } : { BAT: 4, BOWL: 3, AR: 2, WK: 1 };
  const squad: Player[] = [];
  for (const role of ['WK', 'AR', 'BOWL', 'BAT'] as const) {
    const picks = pool.filter((p) => p.primaryRole === role && !squad.includes(p)).slice(start, start + req[role]);
    squad.push(...picks);
  }
  let i = start;
  while (squad.length < size && i < pool.length) {
    if (!squad.includes(pool[i])) squad.push(pool[i]);
    i++;
  }
  return squad.slice(0, size);
}

function pct(arr: number[], p: number) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))];
}

for (const format of ['5v5', '11v11'] as SquadFormat[]) {
  for (const pitch of ['flat', 'balanced', 'bowler'] as Pitch[]) {
    const scores: number[] = [];
    const allOuts: number[] = [];
    let strongWins = 0;
    let games = 0;
    let sixes = 0;
    let wkts = 0;
    let allOutCount = 0;
    let lowScores = 0;
    const size = format === '5v5' ? 5 : 11;
    const n = 400;
    for (let i = 0; i < n; i++) {
      const strongIsHome = i % 2 === 0;
      const strongSquad = pickSquad(0, size, true);
      const weakSquad = pickSquad(i % 5, size, false);
      const home = teamFrom('Home', strongIsHome ? strongSquad : weakSquad);
      const away = teamFrom('Away', strongIsHome ? weakSquad : strongSquad);
      const res = simulateMatch(home, away, home.players, away.players, {
        seed: 1000 + i * 7919,
        pitch,
        format,
        allowSuperOver: false,
      });
      for (const inn of res.innings) {
        scores.push(inn.runs);
        allOuts.push(inn.allOut ? 1 : 0);
        if (inn.allOut) allOutCount++;
        if (inn.runs < 50) lowScores++;
        wkts += inn.wickets;
        for (const bat of inn.batting) sixes += bat.sixes;
      }
      if (res.resultType === 'win') {
        games++;
        if (res.winnerTeamId === (strongIsHome ? 'Home' : 'Away')) strongWins++;
      }
    }
    console.log(
      `${format} ${pitch.padEnd(8)} avg=${(scores.reduce((x, y) => x + y, 0) / scores.length).toFixed(1)} p10=${pct(scores, 0.1)} med=${pct(scores, 0.5)} p90=${pct(scores, 0.9)} max=${Math.max(...scores)} min=${Math.min(...scores)} allOut=${((allOuts.reduce((x, y) => x + y, 0) / allOuts.length) * 100).toFixed(1)}% wkts=${(wkts / (n * 2)).toFixed(2)} 6s=${(sixes / (n * 2)).toFixed(1)} strongWin=${((strongWins / games) * 100).toFixed(0)}% <50=${lowScores}`,
    );
  }
}
