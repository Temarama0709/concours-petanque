// Mode démo : lance les émulateurs Firebase (fausse base, rien n'est envoyé en ligne),
// les remplit avec un concours de test, puis ouvre l'application.
// Utilisation : npm run demo   (Java doit être installé pour l'émulateur Firestore)
const { spawn, spawnSync } = require("child_process");

const PROJET = "petanque-concours";
const FS = "127.0.0.1:8080";
const AUTH = "127.0.0.1:9099";
const MOT_DE_PASSE = "petanque";
const enfants = [];

function lancer(commande, args, env = {}) {
  const p = spawn(commande, args, { stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  enfants.push(p);
  return p;
}
function arreter() {
  for (const p of enfants) {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"]);
    else p.kill("SIGINT");
  }
  process.exit(0);
}
process.on("SIGINT", arreter);
process.on("SIGTERM", arreter);

async function attendre(url, nom) {
  for (let i = 0; i < 300; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error(`${nom} n'a pas démarré`);
}

// --- Écriture dans la fausse base (en contournant les règles, comme un administrateur) ---
function valeur(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valeur) } };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "object") return { mapValue: { fields: champs(v) } };
  return { stringValue: String(v) };
}
const champs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valeur(v)]));

async function ecrire(chemin, donnees) {
  const res = await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/${chemin}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: champs(donnees) })
  });
  if (!res.ok) throw new Error(`Écriture ${chemin} : ${await res.text()}`);
}

async function creerCompte(email, admin = false) {
  const res = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: MOT_DE_PASSE, returnSecureToken: true })
  });
  const { localId } = await res.json();
  if (admin) {
    await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJET}/accounts:update`, {
      method: "POST",
      headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
      body: JSON.stringify({ localId, customAttributes: JSON.stringify({ admin: true }) })
    });
  }
  return localId;
}

async function remplir() {
  await creerCompte("admin@test.fr", true);
  const orga = await creerCompte("orga@test.fr");
  const joueurs = [];
  for (let i = 1; i <= 4; i++) joueurs.push(await creerCompte(`joueur${i}@test.fr`));
  const nouveau = await creerCompte("nouveau@test.fr");
  // Comptes validés par l'admin ; nouveau@test.fr reste en attente de validation
  for (let i = 0; i < joueurs.length; i++) await ecrire(`validations/${joueurs[i]}`, { statut: "valide", email: `joueur${i + 1}@test.fr`, updatedAt: new Date() });
  await ecrire(`utilisateurs/${nouveau}`, { email: "nouveau@test.fr", affilie: false, departement: "74", clubId: "", clubNom: "", clubAVerifier: false, updatedAt: new Date() });

  await ecrire(`contributeurs/${orga}`, { email: "orga@test.fr", nom: "Club de démo", club: "Pétanque Démo", telephone: "", credits: 5, illimite: false, createdAt: new Date(), updatedAt: new Date() });

  const dans = (jours) => {
    const d = new Date();
    d.setDate(d.getDate() + jours);
    return d.toISOString().slice(0, 10);
  };
  const concours = [
    ["demo1", "Concours de démo (à gérer)", 0, "Boulodrome des Fins", "Annecy", "74000", "ouvert", "Doublette Senior", 10, orga],
    ["demo2", "Grand prix d'automne", 7, "Parc des sports", "Cluses", "74300", "officiel", "Triplette Senior", 15, null, "defaut-74-13", "CLUSIENNE PETANQUE"],
    ["demo3", "Concours des vétérans", 14, "Place Avet", "Thônes", "74230", "ouvert", "Doublette Veteran", 8, null]
  ];
  for (const [id, title, j, lieu, ville, cp, type, format, prix, auteur, clubId, clubNom] of concours) {
    await ecrire(`concours/${id}`, {
      title, date: dans(j), lieu, ville, cp, type, format, prix, valide: true, inscriptions: true,
      ...(id === "demo1" ? { maxEquipes: 16 } : {}),
      ...(clubNom ? { clubId, clubNom } : {}),
      source: auteur ? "contributeur" : "admin", ...(auteur ? { auteur } : {}), createdAt: new Date()
    });
    await ecrire(`contacts/${id}`, { email: "orga@test.fr", createdAt: new Date() });
  }

  // joueur1 est licencié à la Clusienne : il peut filtrer « Mon club »
  await ecrire(`utilisateurs/${joueurs[0]}`, { email: "joueur1@test.fr", affilie: true, departement: "74", clubId: "defaut-74-13", clubNom: "CLUSIENNE PETANQUE", clubAVerifier: false, updatedAt: new Date() });
  await ecrire(`utilisateurs/${orga}`, { email: "orga@test.fr", affilie: true, departement: "74", clubId: "defaut-74-13", clubNom: "CLUSIENNE PETANQUE", clubAVerifier: false, updatedAt: new Date() });

  // orga gère la Clusienne : quelques licenciés, dont des paiements en attente
  await ecrire("clubsGestion/defaut-74-13", { clubNom: "CLUSIENNE PETANQUE", gestionnaires: [orga], updatedAt: new Date() });
  const licencies = [
    ["MARTIN", "Paul", "07401001", "Senior", "06 11 11 11 11", [["Licence 2027", 45, false], ["Cotisation club", 20, true]], ["Paiera la licence en janvier"]],
    ["BERNARD", "Lucie", "07401002", "Féminine", "06 22 22 22 22", [["Licence 2027", 45, true]], []],
    ["PETIT", "René", "07401003", "Vétéran", "06 33 33 33 33", [["Licence 2027", 45, false]], ["Ancien président", "Clés du local"]],
    ["DURAND", "Hugo", "07401004", "Junior", "", [], []]
  ];
  for (let i = 0; i < licencies.length; i++) {
    const [nom, prenom, licence, categorie, telephone, paiements, commentaires] = licencies[i];
    await ecrire(`clubsGestion/defaut-74-13/licencies/demo-lic${i + 1}`, {
      nom, prenom, licence, categorie, telephone, email: "", adresse: "", naissance: "", uid: null, actif: true,
      paiements: paiements.map(([libelle, montant, paye], k) => ({ id: `p${k}`, libelle, montant, echeance: "2027-01-31", paye, payeLe: paye ? "2026-10-01" : "" })),
      commentaires: commentaires.map((texte, k) => ({ id: `c${k}`, texte, date: "2026-10-15T18:00:00.000Z", auteur: "orga@test.fr" })),
      licenceSuivi: i === 0 ? { saison: "2027", type: "renouvellement", aRenouveler: true, payee: true, reglementAccepte: false, faite: false, faiteLe: "" }
        : i === 1 ? { saison: "2027", type: "renouvellement", aRenouveler: true, payee: true, reglementAccepte: true, faite: true, faiteLe: "2026-11-20" } : {},
      createdAt: new Date(), updatedAt: new Date()
    });
  }
  await ecrire("clubsGestion/defaut-74-13/concoursIndemnises/demo-bol", {
    titre: "Bol d'or de Cluses", date: "2027-06-12", lieu: "Parc des sports, Cluses", concoursId: "", format: "Triplette Senior",
    indemnite: 30, nbEquipesMax: 2, commentaire: "Inscription par le club avant le 1er juin.",
    equipes: [
      { id: "eq1", joueurs: [{ licencieId: "demo-lic1" }, { licencieId: "demo-lic2" }, { licencieId: "demo-lic3" }], statut: "retenue", indemnisee: false },
      { id: "eq2", joueurs: [{ licencieId: "demo-lic4" }, { nom: "Invité extérieur" }], statut: "volontaire", indemnisee: false }
    ],
    createdAt: new Date(), updatedAt: new Date()
  });

  const equipes = [
    [["Jean Dupont", "Marc Petit"], "Annecy"], [["Ali Benali", "Luc Girard"], "Annecy"],
    [["Paul Morel", "René Faure"], "Cluses"], [["Hugo Roux", "Tom Blanc"], "Cluses"],
    [["Éric Garnier", "Yves Chevalier"], "Thônes"], [["Noé Lambert", "Gil Bonnet"], ""],
    [["Léo Fontaine", "Max Rousseau"], ""], [["Sam Vincent", "Jo Muller"], ""]
  ];
  for (let i = 0; i < equipes.length; i++) {
    const [noms, club] = equipes[i];
    await ecrire(`inscriptions/demo-ins${i + 1}`, {
      concoursId: "demo1", joueurs: noms, club, telephone: "06 00 00 00 0" + i, email: "",
      uid: i < 4 ? joueurs[i] : null, statut: i === 3 ? "en_attente" : "validee", createdAt: new Date(Date.now() + i)
    });
  }
  // Concours à la mêlée géré par orga : 11 joueurs inscrits seuls, validés et présents
  await ecrire("concours/demo4", {
    title: "Mêlée du jeudi", date: dans(0), lieu: "Boulodrome des Fins", ville: "Annecy", cp: "74000", type: "ouvert",
    format: "Doublette Senior", prix: 5, valide: true, inscriptions: true, melee: true, source: "contributeur", auteur: orga, createdAt: new Date()
  });
  await ecrire("contacts/demo4", { email: "orga@test.fr", createdAt: new Date() });
  const melees = ["Anne", "Bruno", "Carla", "David", "Emma", "Farid", "Gina", "Hervé", "Inès", "Jules", "Karim"];
  for (let i = 0; i < melees.length; i++) {
    await ecrire(`inscriptions/demo-mel${i + 1}`, {
      concoursId: "demo4", joueurs: [`${melees[i]} Martin`], club: "", telephone: "06 10 00 00 0" + (i % 10), email: "",
      uid: i < 2 ? joueurs[i + 2] : null, statut: "validee", presente: true, createdAt: new Date(Date.now() + i)
    });
  }
  await ecrire("compteurs/demo4", { inscrites: melees.length });

  // joueur4 attend la validation de l'organisateur ; le concours est limité à 16 équipes
  await ecrire("compteurs/demo1", { inscrites: equipes.length });
}

(async () => {
  const java = spawnSync("java", ["-version"], { shell: true });
  if (java.status !== 0) {
    console.error("\n❌ Java n'est pas installé : il est nécessaire pour la fausse base de données.");
    console.error("   Installez-le depuis https://adoptium.net (bouton « Download », version LTS), puis relancez « npm run demo ».\n");
    process.exit(1);
  }
  console.log("\n▶ Démarrage de la fausse base de données…");
  lancer("npx", ["firebase", "emulators:start", "--only", "firestore,auth", "--project", PROJET]);
  await attendre(`http://${FS}`, "L'émulateur Firestore");
  await attendre(`http://${AUTH}`, "L'émulateur d'authentification");
  console.log("▶ Remplissage avec les données de démo…");
  await remplir();
  console.log(`
✅ Mode démo prêt. Comptes de test (mot de passe pour tous : ${MOT_DE_PASSE}) :
   orga@test.fr         organisateur du « Concours de démo », 5 crédits, gestionnaire du club CLUSIENNE PETANQUE
   joueur1@test.fr … joueur4@test.fr   joueurs inscrits au concours de démo (joueur1 : club CLUSIENNE PETANQUE ; joueur4 : en attente de validation)
   nouveau@test.fr      compte en attente de validation par l'admin
   admin@test.fr        administrateur
   Pour jouer à plusieurs : ouvrez une fenêtre de navigation privée par compte.
   Arrêter : Ctrl + C (les données de démo sont effacées).
`);
  lancer("npx", ["react-scripts", "start"], {
    REACT_APP_FIRESTORE_EMULATOR: FS,
    REACT_APP_AUTH_EMULATOR: AUTH
  });
})().catch((e) => {
  console.error("❌", e.message);
  arreter();
});
