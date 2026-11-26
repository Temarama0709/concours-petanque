import React, { useEffect, useState } from "react";
import { Button } from "../ui/button.js";
import { demarrerChrono } from "../../lib/tournoiFirestore.js";

const heure = (ms) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

// Partie au temps : l'organisateur démarre le chrono, tout le monde voit le temps restant
export default function Chrono({ concoursId, tournoi, tour, gestion = false }) {
  const [maintenant, setMaintenant] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setMaintenant(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  const chrono = tournoi.chrono?.tour === tour ? tournoi.chrono : null;
  if (!chrono) {
    return gestion ? (
      <Button variant="navy" className="w-full" onClick={() => demarrerChrono(concoursId, tour)}>
        Démarrer le chrono de la partie {tour} ({tournoi.dureeMinutes} min)
      </Button>
    ) : null;
  }
  const fin = chrono.debut + tournoi.dureeMinutes * 60000;
  const reste = Math.ceil((fin - maintenant) / 60000);
  return (
    <div className={`rounded-xl p-3 text-center ${reste > 0 ? "bg-navy text-white" : "bg-jaune text-navy"}`} role="timer">
      <p className="text-xs font-bold uppercase tracking-wider">Partie {tour} · fin à {heure(fin)}</p>
      <p className="text-2xl font-black">{reste > 0 ? `${reste} min restantes` : "Temps écoulé : dernière mène"}</p>
      {gestion && <button type="button" className="text-xs underline mt-1" onClick={() => demarrerChrono(concoursId, tour)}>Redémarrer le chrono</button>}
    </div>
  );
}
