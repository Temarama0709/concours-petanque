import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "../utils/firebase.js";

// Validation des comptes par l'admin : validations/{uid} = { statut: "valide" | "refuse", email }.
// Sans document : compte en attente (utilisé comme un visiteur). Les contributeurs et l'admin sont validés d'office.

// Statut du compte connecté : "valide" | "refuse" | "en_attente" | null (chargement)
export function useStatutCompte(user) {
  const [statut, setStatut] = useState(null);
  useEffect(() => {
    if (!user) {
      setStatut(null);
      return;
    }
    return onSnapshot(
      doc(db, "validations", user.uid),
      (s) => setStatut(s.exists() ? s.data().statut : "en_attente"),
      () => setStatut("en_attente")
    );
  }, [user]);
  return statut;
}

// Admin : toutes les décisions { [uid]: statut }
export function useValidations(actif) {
  const [validations, setValidations] = useState({});
  useEffect(() => {
    if (!actif) return;
    return onSnapshot(
      collection(db, "validations"),
      (s) => setValidations(Object.fromEntries(s.docs.map((d) => [d.id, d.data().statut]))),
      () => setValidations({})
    );
  }, [actif]);
  return validations;
}

// Valide (ou refuse) des comptes ; la personne validée est prévenue dans l'application
export async function deciderComptes(comptes, statut) {
  for (let i = 0; i < comptes.length; i += 200) {
    const batch = writeBatch(db);
    for (const u of comptes.slice(i, i + 200)) {
      batch.set(doc(db, "validations", u.uid), { statut, email: u.email || "", updatedAt: serverTimestamp() });
      if (statut === "valide") {
        batch.set(doc(collection(db, "notifications", u.uid, "items")), {
          titre: "Compte validé ✅",
          texte: "Votre compte est validé : vous pouvez vous inscrire aux concours avec votre compte, suivre vos inscriptions et saisir vos scores.",
          concoursId: "",
          lu: false,
          createdAt: serverTimestamp()
        });
      }
    }
    await batch.commit();
  }
}

// Admin : comptes en attente de validation (ni validés, ni refusés, ni contributeurs, ni admin)
export function useComptesEnAttente(actif, adminUids = []) {
  const validations = useValidations(actif);
  const [utilisateurs, setUtilisateurs] = useState([]);
  const [contributeurs, setContributeurs] = useState(new Set());
  useEffect(() => {
    if (!actif) return;
    const stop1 = onSnapshot(collection(db, "utilisateurs"), (s) => setUtilisateurs(s.docs.map((d) => ({ uid: d.id, ...d.data() }))), () => setUtilisateurs([]));
    const stop2 = onSnapshot(collection(db, "contributeurs"), (s) => setContributeurs(new Set(s.docs.map((d) => d.id))), () => setContributeurs(new Set()));
    return () => {
      stop1();
      stop2();
    };
  }, [actif]);
  return utilisateurs
    .filter((u) => !validations[u.uid] && !contributeurs.has(u.uid) && !adminUids.includes(u.uid))
    .sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
}
