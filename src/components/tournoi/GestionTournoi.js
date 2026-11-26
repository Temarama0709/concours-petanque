import React, { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, updateDoc, where } from "firebase/firestore";
import { db } from "../../utils/firebase.js";
import { Button } from "../ui/button.js";
import { Input } from "../ui/input.js";
import TableauTournoi from "./TableauTournoi.js";
import Chrono from "./Chrono.js";
import {
  attributionTerrains, champion, classementParties, classementPoule, composerPoules, etatParties, historiqueMelee, melanger,
  partieGagnantGagnant, partiesInitialesPoule, partiesMelee, partiesSuivantesPoule, premierePartie, premierTourFinale,
  repartitionPoules, tirerEquipesMelee, tourSuivantFinale
} from "../../lib/tournoi.js";
import { attribuerTerrains, creerParties, enregistrerTirage, supprimerTournoi, tirerPartieSuivante } from "../../lib/tournoiFirestore.js";
import { EMAIL_VALIDE, joueursParEquipe } from "../../lib/formats.js";
import { todayKey } from "../../lib/dates.js";
import { STATUTS_INSCRIPTION, ajouterEquipeOrganisateur, statutDe, supprimerInscription } from "../../lib/inscriptions.js";
import { BoutonsValidation } from "../InscriptionsAdmin.js";

const titre = "text-[15px] font-black uppercase tracking-wider";

// Pointage des équipes, tirage, puis déroulement du concours (réservé à l'organisateur)
export default function GestionTournoi({ concours, tournoi, parties }) {
  if (!tournoi) return <PreparationTirage concours={concours} />;
  if (tournoi.format === "parties" || tournoi.format === "melee") return <DeroulementParties concours={concours} tournoi={tournoi} parties={parties} />;
  return <DeroulementTournoi concours={concours} tournoi={tournoi} parties={parties} />;
}

// Équipes d'une mêlée : { id, numero, nom, club, uid, joueurs: [ids] }
const equipesDeMelee = (groupes, joueursParId, prefixe, tour = null) =>
  groupes.map((ids, k) => ({
    id: `${prefixe}${k + 1}`,
    numero: k + 1,
    nom: ids.map((j) => joueursParId[j].nom).join(" / "),
    club: "",
    uid: ids.map((j) => joueursParId[j].uid).find(Boolean) || null,
    joueurs: ids,
    ...(tour ? { tour } : {})
  }));

// Formules proposées au tirage
const FORMULES_EQUIPES = [
  ["poules", "Poules puis phase finale", "poules de 4 (gagnants, perdants, barrage), 2 qualifiés par poule."],
  ["elimination", "Élimination directe", "dès le premier tour."],
  ["parties", "Concours en parties", "nombre de parties au choix : 1re partie tirée au sort, puis gagnant contre gagnant. Classement aux victoires puis au goal-average."]
];
const FORMULES_MELEE = [
  ["melee-poules", "Mêlée, puis poules", "les équipes sont tirées au sort une fois, puis poules et phase finale."],
  ["melee", "Mêlée-démêlée", "nouvelles équipes tirées au sort avant chaque partie, nombre de parties au choix. Classement individuel."]
];

function PreparationTirage({ concours }) {
  const [inscriptions, setInscriptions] = useState(null);
  const [format, setFormat] = useState(concours.melee ? "melee" : "poules");
  const [nbParties, setNbParties] = useState(4);
  const [auTemps, setAuTemps] = useState(!!concours.melee);
  const [dureeMinutes, setDureeMinutes] = useState(50);
  const [nbTerrains, setNbTerrains] = useState(8);
  const [pointsGagnants, setPointsGagnants] = useState(13);
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "inscriptions"), where("concoursId", "==", concours.id));
    return onSnapshot(
      q,
      (s) => setInscriptions(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))),
      () => setInscriptions([])
    );
  }, [concours.id]);

  // Seules les inscriptions validées peuvent être pointées et participer au tirage
  const presentes = (inscriptions || []).filter((i) => i.presente && statutDe(i) === "validee");
  const validees = (inscriptions || []).filter((i) => statutDe(i) === "validee");
  const poulesPossibles = !!repartitionPoules(presentes.length);
  const formatEffectif = format === "poules" && !poulesPossibles ? "elimination" : format;
  const parParties = format === "parties" || format === "melee";
  const estMelee = format.startsWith("melee");
  // Mêlée : chaque nom inscrit est un joueur (une inscription à plusieurs est séparée)
  const nbJoueurs = presentes.reduce((n, i) => n + i.joueurs.length, 0);
  const tailleMelee = Math.max(2, joueursParEquipe(concours.format));

  const basculer = (i) => updateDoc(doc(db, "inscriptions", i.id), { presente: !i.presente });
  const toutPointer = () => validees.filter((i) => !i.presente).forEach(basculer);

  const retirer = (i) => {
    if (window.confirm(`Retirer l'équipe « ${i.joueurs.join(" / ")} » ?`)) supprimerInscription(i);
  };

  const lancer = async () => {
    if (estMelee ? nbJoueurs < 4 : presentes.length < 2) return setErreur(estMelee ? "Il faut au moins 4 joueurs présents." : "Il faut au moins 2 équipes présentes.");
    const n = Number(nbParties);
    if (parParties && (!Number.isInteger(n) || n < 1 || n > 12)) return setErreur("Choisissez entre 1 et 12 parties.");
    const duree = Number(dureeMinutes);
    if (auTemps && (!Number.isInteger(duree) || duree < 5 || duree > 180)) return setErreur("Durée d'une partie : entre 5 et 180 minutes.");
    const quoi = estMelee ? `${nbJoueurs} joueurs` : `${presentes.length} équipes`;
    if (!window.confirm(`Lancer le tirage avec ${quoi} ? Les inscrits ne pourront plus être modifiés.`)) return;
    setErreur("");
    setEnvoi(true);
    try {
      const pg = Number(pointsGagnants);
      const commun = { nbTerrains: Number(nbTerrains), pointsGagnants: pg, auTemps, ...(auTemps ? { dureeMinutes: duree } : {}) };
      if (estMelee) {
        const joueurs = melanger(presentes.flatMap((i) => i.joueurs.map((nom, k) => ({ nom, club: i.club || "", uid: k === 0 ? i.uid || null : null }))))
          .map((j, k) => ({ id: `j${k + 1}`, numero: k + 1, ...j }));
        const parId = Object.fromEntries(joueurs.map((j) => [j.id, j]));
        const ids = joueurs.map((j) => j.id);
        if (format === "melee") {
          const equipes = equipesDeMelee(tirerEquipesMelee(ids, tailleMelee), parId, "p1-", 1);
          await enregistrerTirage(concours.id, {
            ...commun, format: "melee", melee: true, joueurs, tailleEquipe: tailleMelee, nbParties: n, equipes,
            parties: partiesMelee(equipes.map((e) => e.id), 1, pg)
          });
        } else {
          const equipes = equipesDeMelee(tirerEquipesMelee(ids, tailleMelee), parId, "e");
          const poules = repartitionPoules(equipes.length) ? composerPoules(equipes) : [];
          await enregistrerTirage(concours.id, {
            ...commun, format: poules.length ? "poules" : "elimination", melee: true, joueurs, tailleEquipe: tailleMelee, equipes, poules,
            parties: poules.length ? poules.flatMap(partiesInitialesPoule) : premierTourFinale(equipes.map((e) => e.id), [])
          });
        }
        return;
      }
      const numeros = melanger(presentes);
      const equipes = numeros.map((i, k) => ({ id: i.id, numero: k + 1, nom: i.joueurs.join(" / "), club: i.club || "", uid: i.uid || null }));
      if (format === "parties") {
        await enregistrerTirage(concours.id, { ...commun, format: "parties", nbParties: n, equipes, parties: premierePartie(equipes.map((e) => e.id), pg) });
        return;
      }
      let poules = [];
      let partiesTirage;
      if (formatEffectif === "poules") {
        poules = composerPoules(equipes);
        partiesTirage = poules.flatMap(partiesInitialesPoule);
      } else {
        partiesTirage = premierTourFinale(equipes.map((e) => e.id), []);
      }
      await enregistrerTirage(concours.id, { ...commun, format: formatEffectif, equipes, poules, parties: partiesTirage });
    } catch (error) {
      console.error("Tirage:", error);
      setErreur("Le tirage a échoué. Réessayez.");
    } finally {
      setEnvoi(false);
    }
  };

  if (!inscriptions) return <p className="text-ardoise">Chargement des inscriptions…</p>;

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className={titre}>{concours.melee ? `Joueurs (${presentes.length}/${validees.length} présents)` : `Équipes (${presentes.length}/${validees.length} présentes)`}</h3>
          {validees.some((i) => !i.presente) && <Button size="sm" variant="ghost" onClick={toutPointer}>Tout cocher</Button>}
        </div>
        <p className="text-sm text-ardoise">
          Le jour du concours, cochez les équipes présentes : seules elles participent au tirage.
        </p>
        {inscriptions.length === 0 && <p className="text-sm text-ardoise">Aucune inscription pour l'instant.</p>}
        <ul className="divide-y-[1.5px] divide-bord border-y-[1.5px] border-bord">
          {inscriptions.map((i) => {
            const statut = statutDe(i);
            const [libelle, style] = STATUTS_INSCRIPTION[statut];
            return (
            <li key={i.id} className={`flex items-start gap-2 ${statut === "refusee" ? "opacity-60" : ""}`}>
              <label className={`flex-1 min-w-0 flex items-start gap-3 py-2 ${statut === "validee" ? "cursor-pointer" : ""}`}>
                <input type="checkbox" className="mt-1 w-5 h-5 accent-navy" disabled={statut !== "validee"} checked={!!i.presente && statut === "validee"} onChange={() => basculer(i)} />
                <span className="min-w-0 space-y-1">
                  <span className="block font-bold">{i.joueurs.join(" / ")}</span>
                  <span className="block text-sm text-ardoise">
                    {[i.club, i.telephone, i.email, i.surPlace && "ajoutée par l'organisateur", i.uid && "a l'application"].filter(Boolean).join(" · ")}
                  </span>
                  {statut !== "validee" && <span className={`inline-block text-xs font-bold px-1.5 py-0.5 rounded ${style}`}>{libelle}</span>}
                  {statut !== "validee" && <BoutonsValidation ins={i} concours={concours} />}
                </span>
              </label>
              <Button size="sm" variant="ghost" className="mt-1 shrink-0" aria-label={`Retirer ${i.joueurs.join(" / ")}`} onClick={() => retirer(i)}>
                Retirer
              </Button>
            </li>
            );
          })}
        </ul>
        <AjoutEquipe concours={concours} />
      </section>

      <section className="space-y-3">
        <h3 className={titre}>Tirage</h3>
        <fieldset className="space-y-2">
          <legend className="text-sm font-bold mb-1">Formule</legend>
          {(concours.melee ? FORMULES_MELEE : FORMULES_EQUIPES).map(([id, nom, detail]) => (
            <label key={id} className="flex items-start gap-2 text-sm">
              <input type="radio" name="format" className="mt-1 accent-navy" checked={format === id} onChange={() => { setFormat(id); setAuTemps(id === "parties" || id === "melee"); }} />
              <span>
                <b>{nom}</b> : {detail}
                {id === "poules" && format === "poules" && !poulesPossibles && presentes.length > 0 && (
                  <span className="block text-jaune-texte">Il faut au moins 6 équipes pour faire des poules : élimination directe à la place.</span>
                )}
              </span>
            </label>
          ))}
          {!concours.melee && (
            <p className="text-xs text-ardoise">Pour un concours à la mêlée (inscriptions individuelles), cochez « à la mêlée » dans la fiche du concours, partie Organisation.</p>
          )}
        </fieldset>
        {estMelee && (
          <p className="text-sm rounded-[10px] bg-fond px-3 py-2">
            {nbJoueurs} joueurs → équipes de {tailleMelee}
            {tailleMelee === 2 ? " (une triplette si le nombre est impair)" : " (une ou deux doublettes pour compléter)"}.
          </p>
        )}
        {parParties && (
          <label className="text-sm font-bold space-y-1 block">
            <span className="block">Nombre de parties</span>
            <Input type="number" min="1" max="12" value={nbParties} onChange={(e) => setNbParties(e.target.value)} />
          </label>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 accent-navy" checked={auTemps} onChange={(e) => setAuTemps(e.target.checked)} />
          <span><b>Parties au temps</b> : chaque partie est limitée dans le temps ; le score final peut être inférieur à {pointsGagnants}.</span>
        </label>
        {auTemps && (
          <label className="text-sm font-bold space-y-1 block">
            <span className="block">Durée d'une partie (minutes)</span>
            <Input type="number" min="5" max="180" value={dureeMinutes} onChange={(e) => setDureeMinutes(e.target.value)} />
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-bold space-y-1">
            <span className="block">Nombre de terrains</span>
            <Input type="number" min="1" max="200" value={nbTerrains} onChange={(e) => setNbTerrains(e.target.value)} />
          </label>
          <label className="text-sm font-bold space-y-1">
            <span className="block">Parties en</span>
            <select className="w-full h-11 px-3 bg-fond rounded-[10px]" value={pointsGagnants} onChange={(e) => setPointsGagnants(e.target.value)}>
              <option value={13}>13 points</option>
              <option value={11}>11 points</option>
            </select>
          </label>
        </div>
        {erreur && <p className="text-sm font-semibold text-red-700">{erreur}</p>}
        <Button className="w-full" disabled={envoi || (estMelee ? nbJoueurs < 4 : presentes.length < 2)} onClick={lancer}>
          {envoi ? "Tirage…" : `Lancer le tirage (${estMelee ? `${nbJoueurs} joueurs` : `${presentes.length} équipes`})`}
        </Button>
      </section>
    </div>
  );
}

function DeroulementTournoi({ concours, tournoi, parties }) {
  const [erreur, setErreur] = useState("");
  const poulesFinies = useMemo(
    () => tournoi.poules.map((poule) => classementPoule(poule, parties.filter((p) => p.phase === "poule" && p.poule === poule.nom))),
    [tournoi.poules, parties]
  );
  const finale = parties.filter((p) => p.phase === "finale");
  const toutesPoulesFinies = tournoi.poules.length > 0 && poulesFinies.every((c) => c.termine);
  const gagnant = champion(finale);

  // Déroulement automatique tant que cet écran est ouvert : tours suivants et terrains libres
  useEffect(() => {
    const aCreer = [];
    tournoi.poules.forEach((poule) => {
      aCreer.push(...partiesSuivantesPoule(poule, parties.filter((p) => p.phase === "poule" && p.poule === poule.nom)));
    });
    aCreer.push(...tourSuivantFinale(finale));
    const champs = gagnant && tournoi.statut !== "termine" ? { statut: "termine" } : null;
    if (aCreer.length || champs) creerParties(concours.id, tournoi, aCreer, champs).catch((e) => setErreur(e.message));
    const terrains = attributionTerrains(parties, tournoi.nbTerrains);
    if (terrains.length) attribuerTerrains(concours.id, terrains).catch((e) => setErreur(e.message));
    // eslint-disable-next-line
  }, [parties, tournoi]);

  const lancerFinale = async () => {
    const origine = {};
    const premiers = [];
    const seconds = [];
    tournoi.poules.forEach((poule, k) => {
      const [p1, p2] = poulesFinies[k].qualifies;
      premiers.push(p1);
      seconds.push(p2);
      origine[p1] = poule.nom;
      origine[p2] = poule.nom;
    });
    await creerParties(concours.id, tournoi, premierTourFinale(premiers, seconds, (id) => origine[id]), { statut: "finale" });
  };

  const annuler = async () => {
    if (!window.confirm("Annuler le tirage ? Toutes les parties et tous les scores seront effacés.")) return;
    await supprimerTournoi(concours.id, parties);
  };

  const aJouer = parties.filter((p) => p.equipeB != null && p.statut !== "validee").length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-fond p-3 text-sm space-y-1">
        <p>
          <b>{tournoi.equipes.length} équipes</b>{tournoi.melee && ` tirées à la mêlée (${tournoi.joueurs?.length} joueurs)`} ·{" "}
          {tournoi.format === "poules" ? `${tournoi.poules.length} poules` : "élimination directe"} ·{" "}
          {tournoi.nbTerrains} terrains · parties en {tournoi.pointsGagnants}{tournoi.auTemps && ` ou ${tournoi.dureeMinutes} min`}
        </p>
        <p className="text-ardoise">
          {gagnant ? "Concours terminé." : `${aJouer} partie${aJouer > 1 ? "s" : ""} en cours ou à jouer. `}
          {!gagnant && "Les tours suivants et les terrains libres sont attribués automatiquement tant que cet écran est ouvert."}
        </p>
      </div>
      {erreur && <p className="text-sm font-semibold text-red-700">{erreur}</p>}
      {toutesPoulesFinies && finale.length === 0 && (
        <Button className="w-full" onClick={lancerFinale}>Lancer la phase finale ({tournoi.poules.length * 2} équipes)</Button>
      )}
      <TableauTournoi concoursId={concours.id} tournoi={tournoi} parties={parties} mode="orga" />
      <Button variant="destructive" size="sm" onClick={annuler}>Annuler le tirage</Button>
    </div>
  );
}

// Concours en parties ou mêlée-démêlée : l'organisateur tire chaque partie quand la précédente est finie
function DeroulementParties({ concours, tournoi, parties }) {
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const { tour, termine } = etatParties(parties);
  const derniere = tour >= tournoi.nbParties;
  const melee = tournoi.format === "melee";

  // Terrains libres, et fin du concours après la dernière partie
  useEffect(() => {
    const terrains = attributionTerrains(parties, tournoi.nbTerrains);
    if (terrains.length) attribuerTerrains(concours.id, terrains).catch((e) => setErreur(e.message));
    if (termine && derniere && tournoi.statut !== "termine") creerParties(concours.id, tournoi, [], { statut: "termine" }).catch((e) => setErreur(e.message));
  }, [parties, tournoi, termine, derniere, concours.id]);

  const tirerSuivante = async () => {
    setEnvoi(true);
    setErreur("");
    const t = tour + 1;
    try {
      if (melee) {
        const joueursParId = Object.fromEntries(tournoi.joueurs.map((j) => [j.id, j]));
        const groupes = tirerEquipesMelee(tournoi.joueurs.map((j) => j.id), tournoi.tailleEquipe, historiqueMelee(tournoi.equipes, parties));
        const equipes = equipesDeMelee(groupes, joueursParId, `p${t}-`, t);
        await tirerPartieSuivante(concours.id, tournoi, equipes, partiesMelee(equipes.map((e) => e.id), t, tournoi.pointsGagnants));
      } else {
        const classement = classementParties(tournoi.equipes.map((e) => e.id), parties);
        await tirerPartieSuivante(concours.id, tournoi, [], partieGagnantGagnant(classement, t, tournoi.pointsGagnants));
      }
    } catch (e) {
      console.error("Tirage de la partie:", e);
      setErreur("Le tirage a échoué. Réessayez.");
    } finally {
      setEnvoi(false);
    }
  };

  const annuler = async () => {
    if (!window.confirm("Annuler le tirage ? Toutes les parties et tous les scores seront effacés.")) return;
    await supprimerTournoi(concours.id, parties);
  };

  const aJouer = parties.filter((p) => p.tour === tour && p.equipeB != null && p.statut !== "validee").length;
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-fond p-3 text-sm space-y-1">
        <p>
          <b>{melee ? `Mêlée-démêlée · ${tournoi.joueurs.length} joueurs` : `Concours en parties · ${tournoi.equipes.length} équipes`}</b> ·{" "}
          partie {tour} sur {tournoi.nbParties} · {tournoi.nbTerrains} terrains · en {tournoi.pointsGagnants}
          {tournoi.auTemps && ` ou ${tournoi.dureeMinutes} min`}
        </p>
        <p className="text-ardoise">
          {termine
            ? derniere ? "Concours terminé : classement final ci-dessous." : `Partie ${tour} terminée.`
            : `${aJouer} partie${aJouer > 1 ? "s" : ""} en cours ou à jouer. Les terrains libres sont attribués automatiquement.`}
        </p>
      </div>
      {tournoi.auTemps && !termine && <Chrono concoursId={concours.id} tournoi={tournoi} tour={tour} gestion />}
      {erreur && <p className="text-sm font-semibold text-red-700">{erreur}</p>}
      {termine && !derniere && (
        <Button className="w-full" disabled={envoi} onClick={tirerSuivante}>
          {envoi ? "Tirage…" : melee ? `Tirage de la mêlée pour la partie ${tour + 1}` : `Tirage de la partie ${tour + 1} (gagnant contre gagnant)`}
        </Button>
      )}
      <TableauTournoi concoursId={concours.id} tournoi={tournoi} parties={parties} mode="orga" />
      <Button variant="destructive" size="sm" onClick={annuler}>Annuler le tirage</Button>
    </div>
  );
}

// L'organisateur inscrit une équipe lui-même (par téléphone, à l'avance ou sur place)
function AjoutEquipe({ concours }) {
  const nb = concours.melee ? 1 : joueursParEquipe(concours.format);
  const vide = { joueurs: Array(nb).fill(""), club: "", telephone: "", email: "" };
  const [form, setForm] = useState(vide);
  const jourJ = concours.date <= todayKey();
  const [presente, setPresente] = useState(jourJ);
  const [erreur, setErreur] = useState("");

  const ajouter = async (e) => {
    e.preventDefault();
    const joueurs = form.joueurs.map((j) => j.trim()).filter(Boolean);
    const telephone = form.telephone.trim();
    const email = form.email.trim();
    if (!joueurs.length) return setErreur("Indiquez au moins le nom d'un joueur.");
    if (telephone && !/^[0-9 +.]{6,20}$/.test(telephone)) return setErreur("Le numéro de téléphone n'est pas valide.");
    if (email && !EMAIL_VALIDE.test(email)) return setErreur("L'adresse e-mail n'est pas valide.");
    setErreur("");
    // Formulaire vidé tout de suite : on peut saisir l'équipe suivante sans attendre le serveur
    const saisie = form;
    setForm(vide);
    try {
      await ajouterEquipeOrganisateur(concours.id, {
        joueurs,
        club: saisie.club.trim(),
        telephone,
        email,
        uid: null,
        presente
      });
    } catch (error) {
      console.error("Ajout d'équipe:", error);
      setForm(saisie);
      setErreur("L'ajout a échoué. Réessayez.");
    }
  };

  const champ = (cle) => ({ value: form[cle], onChange: (e) => setForm((f) => ({ ...f, [cle]: e.target.value })) });

  return (
    <form onSubmit={ajouter} className="rounded-xl bg-fond p-3 space-y-2">
      <p className="text-sm font-bold">{concours.melee ? "Ajouter un joueur" : "Ajouter une équipe"}</p>
      {form.joueurs.map((nom, k) => (
        <Input
          key={k}
          className="bg-white"
          aria-label={`Joueur ${k + 1}`}
          placeholder={nb === 1 ? "Nom et prénom" : `Joueur ${k + 1} : nom et prénom`}
          maxLength={80}
          value={nom}
          onChange={(e) => setForm((f) => ({ ...f, joueurs: f.joueurs.map((j, x) => (x === k ? e.target.value : j)) }))}
        />
      ))}
      <Input className="bg-white" aria-label="Club" placeholder="Club (facultatif)" maxLength={80} {...champ("club")} />
      <div className="grid grid-cols-2 gap-2">
        <Input className="bg-white" type="tel" aria-label="Téléphone" placeholder="Téléphone (facultatif)" maxLength={20} {...champ("telephone")} />
        <Input className="bg-white" type="email" aria-label="E-mail" placeholder="E-mail (facultatif)" maxLength={200} {...champ("email")} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="w-4 h-4 accent-navy" checked={presente} onChange={(e) => setPresente(e.target.checked)} />
        Équipe présente (pointée pour le tirage)
      </label>
      {erreur && <p className="text-sm font-semibold text-red-700">{erreur}</p>}
      <Button type="submit" size="sm" variant="navy">{concours.melee ? "Ajouter le joueur" : "Ajouter l'équipe"}</Button>
    </form>
  );
}
