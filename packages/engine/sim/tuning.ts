/** Réglages du tacticien, trouvés en rejouant des débuts de combat enregistrés. Ils ne changent rien au jeu, seulement au juge. */
export const TUNING = {
  /** Part de la perte future prévue qui est vraiment subie : le bot s'adapte tour par tour, le modèle non. */
  future: 0.85,
  /** Prix fixe d'un tour de plus. */
  turn: 0.25,
  /** Énergie en main, pour classer les suites à prolonger. */
  energy: 2.2,
  /** Prix d'un ravitaillement, multiplicateur. */
  potion: 1,
  /** Valeur d'une carte piochée pendant le tour, par énergie qu'elle utilise. */
  fresh: 3.4,
  /** Survie : hauteur et échelle du bonus. */
  safety: 55,
  scale: 11,
  /** Poids du Renfort face aux dégâts essayés pour la suite du combat. */
  leans: [0.6, 1, 1.5],
  /** Horizon du modèle, en tours. */
  horizon: 14,
  /** Part des à-coups ennemis que le joueur efface en se couvrant au bon moment. */
  timing: 0.6,
};
