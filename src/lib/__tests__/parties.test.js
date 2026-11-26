import {
  STATUTS, classementJoueurs, classementParties, etatParties, historiqueMelee, partieGagnantGagnant, partiesMelee,
  premierePartie, scoreValide, taillesMelee, tirerEquipesMelee
} from "../tournoi.js";

const graine = (n) => () => { n = (n * 16807) % 2147483647; return (n - 1) / 2147483646; };
const jouer = (parties, gagneA) => parties.map((p, i) => p.equipeB == null ? p : ({ ...p, statut: STATUTS.VALIDEE, scoreA: gagneA(p, i) ? 13 : 5, scoreB: gagneA(p, i) ? 5 : 13 }));

test("score au temps : le gagnant peut avoir moins de 13 points", () => {
  expect(scoreValide(9, 7, 13)).toBe(false);
  expect(scoreValide(9, 7, 13, true)).toBe(true);
  expect(scoreValide(7, 7, 13, true)).toBe(false);
  expect(scoreValide(14, 7, 13, true)).toBe(false);
});

test("1re partie : tirage au sort, exempt gagnant 13 à 7 si nombre impair", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const ps = premierePartie(ids, 13, graine(3));
  expect(ps).toHaveLength(3);
  expect(new Set(ps.flatMap((p) => [p.equipeA, p.equipeB]).filter(Boolean))).toEqual(new Set(ids));
  const exempt = ps.find((p) => p.equipeB == null);
  expect(exempt).toMatchObject({ statut: STATUTS.VALIDEE, scoreA: 13, scoreB: 7, phase: "partie", tour: 1 });
});

test("gagnant contre gagnant, sans revoir le même adversaire", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  let parties = jouer(premierePartie(ids, 13, graine(7)), () => true);
  const gagnants1 = new Set(parties.map((p) => p.equipeA));
  const p2 = partieGagnantGagnant(classementParties(ids, parties), 2);
  expect(p2).toHaveLength(4);
  for (const p of p2) {
    expect(gagnants1.has(p.equipeA)).toBe(gagnants1.has(p.equipeB)); // gagnants ensemble, perdants ensemble
    expect(parties.some((x) => [x.equipeA, x.equipeB].includes(p.equipeA) && [x.equipeA, x.equipeB].includes(p.equipeB))).toBe(false);
  }
  parties = [...parties, ...jouer(p2, () => true)];
  const c = classementParties(ids, parties);
  expect(c[0].victoires).toBe(2);
  expect(c[c.length - 1].victoires).toBe(0);
  expect(etatParties(parties)).toEqual({ tour: 2, termine: true });
});

test("l'exempt ne revient pas à la même équipe", () => {
  const ids = ["a", "b", "c", "d", "e"];
  let parties = jouer(premierePartie(ids, 13, graine(11)), () => true);
  const premierExempt = parties.find((p) => p.equipeB == null).equipeA;
  const p2 = partieGagnantGagnant(classementParties(ids, parties), 2);
  expect(p2.find((p) => p.equipeB == null).equipeA).not.toBe(premierExempt);
});

test("mêlée : tailles des équipes", () => {
  expect(taillesMelee(8, 2)).toEqual([2, 2, 2, 2]);
  expect(taillesMelee(9, 2)).toEqual([3, 2, 2, 2]);
  expect(taillesMelee(9, 3)).toEqual([3, 3, 3]);
  expect(taillesMelee(11, 3)).toEqual([3, 3, 3, 2]);
  expect(taillesMelee(10, 3)).toEqual([3, 3, 2, 2]);
});

test("mêlée-démêlée : nouvelles équipes à chaque partie, sans reformer les mêmes", () => {
  const joueurs = Array.from({ length: 12 }, (_, i) => `j${i}`);
  const t1 = tirerEquipesMelee(joueurs, 2, undefined, graine(5));
  expect(t1.flat().sort()).toEqual([...joueurs].sort());
  const equipes1 = t1.map((j, k) => ({ id: `r1-${k}`, joueurs: j }));
  const parties1 = jouer(partiesMelee(equipes1.map((e) => e.id), 1), (p, i) => i % 2 === 0);
  const t2 = tirerEquipesMelee(joueurs, 2, historiqueMelee(equipes1, parties1), graine(9));
  const paires1 = new Set(t1.map((e) => [...e].sort().join("|")));
  expect(t2.some((e) => paires1.has([...e].sort().join("|")))).toBe(false);
  const equipes2 = t2.map((j, k) => ({ id: `r2-${k}`, joueurs: j }));
  const classement = classementJoueurs(joueurs, [...equipes1, ...equipes2], parties1);
  expect(classement).toHaveLength(12);
  expect(classement[0].victoires).toBe(1);
  expect(classement[0].joues).toBe(1);
});
