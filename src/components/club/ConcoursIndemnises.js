import React, { useState } from "react";
import { Button } from "../ui/button.js";
import { Input } from "../ui/input.js";
import { IconX } from "../ui/icons.js";
import { FORMATS, FORMAT_LABELS, joueursParEquipe } from "../../lib/formats.js";
import { formatShort, todayKey } from "../../lib/dates.js";
import {
  CONCOURS_INDEMNISE_VIDE, ajouterConcoursIndemnise, enregistrerConcoursIndemnise, euros, nomJoueurEquipe, nouvelleEquipe,
  supprimerConcoursIndemnise, useConcoursIndemnises
} from "../../lib/club.js";

const CHAMP_SELECT = "w-full h-11 px-3 bg-fond text-navy rounded-[10px] border-2 border-transparent focus:outline-none focus:border-jaune";
const titre = "text-[13px] font-black uppercase tracking-wider";
const AUTRE = "__autre";

const retenues = (c) => (c.equipes || []).filter((e) => e.statut === "retenue");

// Concours que le club indemnise (Bol d'or, championnats…) et équipes volontaires pour y aller
export default function ConcoursIndemnises({ gestion, licencies, concoursList }) {
  const liste = useConcoursIndemnises(gestion.id);
  const [fiche, setFiche] = useState(null);
  const [passes, setPasses] = useState(false);
  if (!liste) return <p className="text-ardoise">Chargement…</p>;

  const aVenir = liste.filter((c) => !c.date || c.date >= todayKey());
  const visibles = passes ? liste : aVenir;
  const ficheAJour = fiche?.id ? liste.find((c) => c.id === fiche.id) || null : fiche;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-ardoise">Les concours pour lesquels le club prend en charge les équipes, et qui est volontaire.</p>
        <Button className="shrink-0" onClick={() => setFiche({ ...CONCOURS_INDEMNISE_VIDE })}>+ Ajouter</Button>
      </div>
      {liste.length > aVenir.length && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="w-4 h-4 accent-navy" checked={passes} onChange={(e) => setPasses(e.target.checked)} />
          Afficher aussi les concours passés ({liste.length - aVenir.length})
        </label>
      )}
      {visibles.length === 0 && <p className="text-sm text-ardoise">Aucun concours indemnisé à venir. Ajoutez-en un avec <b>+ Ajouter</b>.</p>}
      <ul className="space-y-2">
        {visibles.map((c) => {
          const r = retenues(c).length;
          const n = (c.equipes || []).length;
          return (
            <li key={c.id}>
              <button type="button" onClick={() => setFiche(c)}
                className={`w-full text-left rounded-xl border-2 p-3 hover:bg-fond ${c.date && c.date < todayKey() ? "border-bord opacity-70" : "border-bord"}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-black truncate">{c.titre}</span>
                    <span className="block text-sm text-ardoise truncate">
                      {c.date && <span className="capitalize">{formatShort(c.date)}</span>}
                      {[c.lieu, FORMAT_LABELS[c.format] || c.format].filter(Boolean).map((x, i) => (i > 0 || c.date ? ` · ${x}` : x)).join("")}
                    </span>
                  </span>
                  {c.indemnite != null && <span className="shrink-0 text-sm font-black">{euros(c.indemnite)}<span className="text-xs font-bold text-ardoise"> /équipe</span></span>}
                </div>
                <p className="text-sm mt-1">
                  <b>{n}</b> équipe{n > 1 ? "s" : ""} volontaire{n > 1 ? "s" : ""}
                  {r > 0 && <> · <b>{r}</b> retenue{r > 1 ? "s" : ""}{c.nbEquipesMax ? ` sur ${c.nbEquipesMax}` : ""}</>}
                  {c.indemnite != null && r > 0 && <> · total {euros(c.indemnite * r)}</>}
                </p>
              </button>
            </li>
          );
        })}
      </ul>
      {fiche && (
        <FicheConcoursIndemnise
          key={fiche.id || "nouveau"}
          clubId={gestion.id}
          concours={ficheAJour || fiche}
          licencies={licencies}
          concoursList={concoursList}
          onCree={setFiche}
          onFermer={() => setFiche(null)}
        />
      )}
    </div>
  );
}

function FicheConcoursIndemnise({ clubId, concours, licencies, concoursList, onCree, onFermer }) {
  const [c, setC] = useState({ ...CONCOURS_INDEMNISE_VIDE, ...concours });
  const [modifie, setModifie] = useState(false);
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const nouveau = !c.id;
  const actifs = licencies.filter((l) => l.actif !== false);
  const parId = Object.fromEntries(licencies.map((l) => [l.id, l]));

  const champ = (nom) => ({
    value: c[nom] ?? "",
    onChange: (e) => {
      setC({ ...c, [nom]: e.target.value });
      setModifie(true);
    }
  });

  const sauver = async (fiche) => {
    setErreur("");
    if (!fiche.titre.trim()) {
      setErreur("Le nom du concours est obligatoire.");
      return;
    }
    const indemnite = fiche.indemnite === "" || fiche.indemnite == null ? null : parseFloat(String(fiche.indemnite).replace(",", "."));
    const nbEquipesMax = parseInt(fiche.nbEquipesMax || 0, 10) || 0;
    if (indemnite != null && (!Number.isFinite(indemnite) || indemnite < 0)) {
      setErreur("Indemnité invalide.");
      return;
    }
    setEnvoi(true);
    try {
      const propre = { ...fiche, titre: fiche.titre.trim(), indemnite, nbEquipesMax };
      if (propre.id) await enregistrerConcoursIndemnise(clubId, propre);
      else {
        const ref = await ajouterConcoursIndemnise(clubId, propre);
        onCree({ ...propre, id: ref.id });
      }
      setModifie(false);
    } catch (e) {
      console.error("Concours indemnisé:", e);
      setErreur("Enregistrement refusé : vérifiez les champs.");
    } finally {
      setEnvoi(false);
    }
  };

  // Équipes : enregistrées aussitôt pour un concours déjà créé
  const changerEquipes = (equipes) => {
    const fiche = { ...c, equipes };
    setC(fiche);
    if (!nouveau) sauver(fiche);
    else setModifie(true);
  };

  const reprendre = (id) => {
    const k = concoursList.find((x) => x.id === id);
    if (!k) return;
    setC({ ...c, concoursId: k.id, titre: c.titre || k.title, date: k.date, lieu: [k.lieu, k.ville].filter(Boolean).join(", "), format: k.format || c.format });
    setModifie(true);
  };

  const supprimer = async () => {
    if (!window.confirm(`Supprimer « ${c.titre} » et ses équipes volontaires ?`)) return;
    await supprimerConcoursIndemnise(clubId, c.id);
    onFermer();
  };

  const fermer = () => {
    if (modifie && !window.confirm("Des modifications ne sont pas enregistrées. Fermer quand même ?")) return;
    onFermer();
  };

  const equipes = c.equipes || [];
  const nbRetenues = retenues(c).length;
  const complet = !!c.nbEquipesMax && nbRetenues >= Number(c.nbEquipesMax);
  const indemnite = c.indemnite === "" || c.indemnite == null ? null : Number(c.indemnite);
  const aVenir = concoursList.filter((k) => k.date >= todayKey()).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 200);

  return (
    <div className="fixed inset-0 z-[1300] bg-navy/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={fermer}>
      <div role="dialog" aria-modal="true" aria-label={nouveau ? "Nouveau concours indemnisé" : c.titre} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white text-navy rounded-t-xl sm:rounded-xl p-4 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-black uppercase tracking-wider truncate">{nouveau ? "Concours indemnisé" : c.titre}</h3>
          <button type="button" aria-label="Fermer la fiche" onClick={fermer} className="w-11 h-11 shrink-0 rounded-[10px] bg-fond flex items-center justify-center"><IconX /></button>
        </div>

        <section className="space-y-2">
          {aVenir.length > 0 && (
            <select aria-label="Reprendre un concours du calendrier" className={CHAMP_SELECT} value={c.concoursId || ""} onChange={(e) => reprendre(e.target.value)}>
              <option value="">Reprendre un concours du calendrier…</option>
              {aVenir.map((k) => <option key={k.id} value={k.id}>{formatShort(k.date)} · {k.ville} · {k.title}</option>)}
            </select>
          )}
          <Input aria-label="Nom du concours" placeholder="Nom (ex. Bol d'or de Cluses) *" maxLength={120} {...champ("titre")} />
          <div className="grid grid-cols-2 gap-2">
            <Input type="date" aria-label="Date" {...champ("date")} />
            <select aria-label="Format" className={CHAMP_SELECT} {...champ("format")}>
              <option value="">Format</option>
              {FORMATS.map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
            </select>
          </div>
          <Input aria-label="Lieu" placeholder="Lieu" maxLength={200} {...champ("lieu")} />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-bold space-y-1">
              <span className="block">Indemnité par équipe (€)</span>
              <Input type="number" min="0" step="0.5" inputMode="decimal" aria-label="Indemnité par équipe" {...champ("indemnite")} />
            </label>
            <label className="text-sm font-bold space-y-1">
              <span className="block">Équipes prises en charge</span>
              <Input type="number" min="0" inputMode="numeric" placeholder="Sans limite" aria-label="Nombre d'équipes prises en charge" {...champ("nbEquipesMax")} />
            </label>
          </div>
          <textarea aria-label="Commentaire" placeholder="Commentaire (inscription, covoiturage, tenue…)" maxLength={2000} rows={2} {...champ("commentaire")}
            className="w-full bg-fond rounded-[10px] border-2 border-transparent focus:outline-none focus:border-jaune px-3 py-2 text-sm" />
          {erreur && <p className="text-sm font-semibold text-red-700">{erreur}</p>}
          <div className="flex gap-2">
            <Button disabled={envoi || (!modifie && !nouveau)} onClick={() => sauver(c)}>{envoi ? "Enregistrement…" : nouveau ? "Créer" : "Enregistrer"}</Button>
            {!nouveau && <Button variant="ghost" className="text-red-700" onClick={supprimer}>Supprimer</Button>}
          </div>
        </section>

        <section className="space-y-2">
          <h4 className={titre}>
            Équipes volontaires ({equipes.length}){nbRetenues > 0 && ` · ${nbRetenues} retenue${nbRetenues > 1 ? "s" : ""}${c.nbEquipesMax ? ` sur ${c.nbEquipesMax}` : ""}`}
          </h4>
          {indemnite != null && nbRetenues > 0 && (
            <p className="text-sm">
              À verser : <b>{euros(indemnite * nbRetenues)}</b>
              {equipes.some((e) => e.indemnisee) && ` · déjà versé : ${euros(indemnite * equipes.filter((e) => e.indemnisee).length)}`}
            </p>
          )}
          {equipes.length === 0 && <p className="text-sm text-ardoise">Aucune équipe volontaire pour l'instant.</p>}
          <ul className="space-y-2">
            {equipes.map((e, k) => (
              <li key={e.id} className={`rounded-[10px] border-2 p-2 space-y-2 ${e.statut === "retenue" ? "border-jaune" : "border-bord"}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-bold min-w-0">{k + 1}. {e.joueurs.map((j) => nomJoueurEquipe(j, parId)).join(" / ")}</p>
                  <button type="button" aria-label={`Retirer l'équipe ${k + 1}`} className="p-1 text-ardoise shrink-0"
                    onClick={() => window.confirm("Retirer cette équipe ?") && changerEquipes(equipes.filter((x) => x.id !== e.id))}>
                    <IconX size={16} />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant={e.statut === "retenue" ? "navy" : "ghost"} disabled={e.statut !== "retenue" && complet}
                    onClick={() => changerEquipes(equipes.map((x) => (x.id === e.id ? { ...x, statut: x.statut === "retenue" ? "volontaire" : "retenue" } : x)))}>
                    {e.statut === "retenue" ? "✓ Retenue" : "Retenir"}
                  </Button>
                  {e.statut === "retenue" && indemnite != null && (
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="w-5 h-5 accent-navy" checked={!!e.indemnisee}
                        onChange={(ev) => changerEquipes(equipes.map((x) => (x.id === e.id ? { ...x, indemnisee: ev.target.checked } : x)))} />
                      Indemnité versée
                    </label>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <AjoutEquipe
            nb={c.format ? joueursParEquipe(c.format) : 3}
            licencies={actifs}
            dejaInscrits={new Set(equipes.flatMap((e) => e.joueurs.map((j) => j.licencieId).filter(Boolean)))}
            onAjouter={(joueurs) => changerEquipes([...equipes, nouvelleEquipe(joueurs)])}
          />
          {nouveau && equipes.length > 0 && <p className="text-xs text-ardoise">Touchez « Créer » pour enregistrer le concours et ses équipes.</p>}
        </section>
      </div>
    </div>
  );
}

// Nouvelle équipe volontaire : un licencié du club par place, ou un nom libre (« Autre… »)
function AjoutEquipe({ nb, licencies, dejaInscrits, onAjouter }) {
  const vide = () => Array.from({ length: nb }, () => ({ choix: "", nom: "" }));
  const [places, setPlaces] = useState(vide);
  const [erreur, setErreur] = useState("");
  const tries = [...licencies].sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`, "fr"));

  const changer = (k, valeurs) => setPlaces((p) => p.map((x, i) => (i === k ? { ...x, ...valeurs } : x)));
  const ajouter = (e) => {
    e.preventDefault();
    const joueurs = places
      .map((p) => (p.choix === AUTRE ? (p.nom.trim() ? { nom: p.nom.trim().slice(0, 80) } : null) : p.choix ? { licencieId: p.choix } : null))
      .filter(Boolean);
    if (!joueurs.length) return setErreur("Choisissez au moins un joueur.");
    const ids = joueurs.map((j) => j.licencieId).filter(Boolean);
    if (new Set(ids).size !== ids.length) return setErreur("Un même joueur est choisi deux fois.");
    setErreur("");
    onAjouter(joueurs);
    setPlaces(vide());
  };

  return (
    <form onSubmit={ajouter} className="rounded-[10px] bg-fond p-2 space-y-2">
      <p className="text-sm font-bold">Ajouter une équipe volontaire</p>
      {places.map((p, k) => (
        <div key={k} className="space-y-1">
          <select aria-label={`Joueur ${k + 1}`} className={`${CHAMP_SELECT} bg-white`} value={p.choix} onChange={(e) => changer(k, { choix: e.target.value })}>
            <option value="">Joueur {k + 1}…</option>
            {tries.map((l) => (
              <option key={l.id} value={l.id}>{l.nom.toUpperCase()} {l.prenom}{dejaInscrits.has(l.id) ? " (déjà dans une équipe)" : ""}</option>
            ))}
            <option value={AUTRE}>Autre (hors liste)…</option>
          </select>
          {p.choix === AUTRE && (
            <Input className="bg-white" aria-label={`Nom du joueur ${k + 1}`} placeholder="Nom et prénom" maxLength={80} value={p.nom} onChange={(e) => changer(k, { nom: e.target.value })} />
          )}
        </div>
      ))}
      {erreur && <p className="text-sm font-semibold text-red-700">{erreur}</p>}
      <Button type="submit" size="sm" variant="navy">Ajouter l'équipe</Button>
    </form>
  );
}
