import type { L10n } from '@angle-mort/engine';

/**
 * Pages légales. Les passages entre [[ ]] sont à compléter par l'éditeur avant la mise en ligne : ils
 * s'affichent surlignés. Ces textes sont une base de travail, à faire relire.
 */
interface Section { h: L10n; p: L10n[] }
export type LegalDoc = 'privacy' | 'terms' | 'legal';

const EDITOR: L10n = { fr: '[[À COMPLÉTER : nom ou raison sociale]], [[À COMPLÉTER : adresse postale]], [[À COMPLÉTER : adresse e-mail de contact]].', en: '[[TO COMPLETE: name or company name]], [[TO COMPLETE: postal address]], [[TO COMPLETE: contact email address]].' };

export const LEGAL: Record<LegalDoc, Section[]> = {
  privacy: [
    { h: { fr: 'Qui traite tes données', en: 'Who handles your data' }, p: [EDITOR] },
    { h: { fr: 'Ce que le jeu enregistre', en: 'What the game stores' }, p: [
      { fr: 'Ton adresse e-mail, ton nom de joueur, ta langue et ton mot de passe, gardé sous une forme chiffrée que personne ne peut relire.', en: 'Your email address, player name, language and password, kept in a scrambled form that nobody can read back.' },
      { fr: 'Tes parties : historique, statistiques, collection, niveaux de difficulté ouverts et partie en cours. En jeu à plusieurs, les autres joueurs voient ton nom, ton tank et ce que tu joues.', en: 'Your runs: history, statistics, collection, unlocked difficulty levels and the run in progress. In multiplayer, other players see your name, your tank and what you play.' },
      { fr: 'Des journaux techniques du serveur web, dont l’adresse IP, pour la sécurité et le dépannage.', en: 'Technical logs from the web server, including your IP address, for security and troubleshooting.' },
    ] },
    { h: { fr: 'Pourquoi', en: 'Why' }, p: [
      { fr: 'Pour faire fonctionner ton compte et tes parties (exécution du contrat), et pour protéger le service contre les abus (intérêt légitime). Aucune publicité, aucune revente, aucun outil de mesure d’audience.', en: 'To run your account and your games (performance of the contract), and to protect the service against abuse (legitimate interest). No advertising, no resale, no analytics.' },
    ] },
    { h: { fr: 'Combien de temps', en: 'For how long' }, p: [
      { fr: 'Les données du compte sont gardées tant que le compte existe, et effacées quand tu le supprimes. Une connexion inactive se ferme après 30 jours. Les comptes dont l’adresse n’est jamais confirmée sont effacés au bout de quelques jours. Journaux techniques : [[À COMPLÉTER : durée]]. Sauvegardes : [[À COMPLÉTER : durée]].', en: 'Account data is kept as long as the account exists and erased when you delete it. An inactive login expires after 30 days. Accounts whose address is never confirmed are erased after a few days. Technical logs: [[TO COMPLETE: duration]]. Backups: [[TO COMPLETE: duration]].' },
    ] },
    { h: { fr: 'Qui d’autre y a accès', en: 'Who else has access' }, p: [
      { fr: 'L’hébergeur du serveur : [[À COMPLÉTER : hébergeur et pays]]. Le service qui envoie les e-mails : [[À COMPLÉTER : fournisseur SMTP et pays]].', en: 'The server host: [[TO COMPLETE: host and country]]. The email delivery service: [[TO COMPLETE: SMTP provider and country]].' },
    ] },
    { h: { fr: 'Cookies et stockage local', en: 'Cookies and local storage' }, p: [
      { fr: 'Un seul cookie, indispensable, te garde connecté. Tes réglages (volume, langue, vitesse) restent dans ton navigateur. Aucun des deux ne sert à te suivre.', en: 'A single essential cookie keeps you logged in. Your settings (volume, language, speed) stay in your browser. Neither is used to track you.' },
    ] },
    { h: { fr: 'Tes droits', en: 'Your rights' }, p: [
      { fr: 'Tu peux consulter, corriger, télécharger et effacer tes données depuis les Réglages. Pour toute autre demande, écris à [[À COMPLÉTER : adresse e-mail de contact]]. Tu peux aussi saisir la CNIL (cnil.fr) ou l’autorité de ton pays.', en: 'You can view, correct, download and erase your data from Settings. For anything else, write to [[TO COMPLETE: contact email address]]. You can also contact the French data protection authority (cnil.fr) or the one in your country.' },
    ] },
    { h: { fr: 'Âge', en: 'Age' }, p: [{ fr: 'Le compte est réservé aux personnes de 15 ans et plus, ou avec l’accord d’un parent.', en: 'Accounts are for people aged 15 and over, or with a parent’s consent.' }] },
  ],
  terms: [
    { h: { fr: 'Le jeu', en: 'The game' }, p: [{ fr: 'Angle Mort est un jeu en ligne gratuit dans sa version actuelle. Il n’y a aucun achat dans le jeu.', en: 'Angle Mort is an online game, free in its current version. There are no in-game purchases.' }] },
    { h: { fr: 'Ton compte', en: 'Your account' }, p: [
      { fr: 'Un compte par personne, avec une adresse valide. Garde ton mot de passe pour toi. Choisis un nom de joueur qui n’insulte personne et n’usurpe l’identité de personne.', en: 'One account per person, with a valid address. Keep your password to yourself. Pick a player name that insults no one and impersonates no one.' },
    ] },
    { h: { fr: 'Ce qui n’est pas permis', en: 'What is not allowed' }, p: [
      { fr: 'Automatiser des parties, exploiter une faille au lieu de la signaler, surcharger le serveur, gâcher volontairement les parties des autres. Un compte qui le fait peut être suspendu ou supprimé.', en: 'Automating runs, exploiting a flaw instead of reporting it, overloading the server, deliberately ruining other people’s runs. An account that does so may be suspended or deleted.' },
    ] },
    { h: { fr: 'Disponibilité', en: 'Availability' }, p: [{ fr: 'Le jeu évolue et peut s’interrompre pour maintenance. Les règles, les cartes et l’équilibrage peuvent changer. Une partie en cours peut être perdue lors d’une mise à jour importante.', en: 'The game evolves and may be interrupted for maintenance. Rules, cards and balance may change. A run in progress may be lost during a major update.' }] },
    { h: { fr: 'Propriété', en: 'Ownership' }, p: [{ fr: 'Le jeu, ses textes, ses images et ses sons restent la propriété de l’éditeur. Tu peux diffuser et filmer tes parties, y compris contre rémunération.', en: 'The game, its texts, images and sounds remain the property of the publisher. You may stream and film your runs, including for money.' }] },
    { h: { fr: 'Responsabilité et droit applicable', en: 'Liability and applicable law' }, p: [{ fr: 'Le jeu est fourni en l’état, sans que cela limite les droits que la loi t’accorde. Droit applicable : [[À COMPLÉTER : droit français, à confirmer]]. Médiateur de la consommation : [[À COMPLÉTER si le jeu devient payant]].', en: 'The game is provided as is, without limiting the rights the law gives you. Applicable law: [[TO COMPLETE: French law, to be confirmed]]. Consumer mediator: [[TO COMPLETE if the game becomes paid]].' }] },
    { h: { fr: 'Changements', en: 'Changes' }, p: [{ fr: 'Si ces conditions changent de façon importante, tu seras prévenu dans le jeu ou par e-mail.', en: 'If these terms change significantly, you will be told in the game or by email.' }] },
  ],
  legal: [
    { h: { fr: 'Éditeur', en: 'Publisher' }, p: [EDITOR, { fr: 'Forme juridique et immatriculation : [[À COMPLÉTER si applicable : forme, capital, SIREN, TVA]].', en: 'Legal form and registration: [[TO COMPLETE if applicable: form, capital, company number, VAT]].' }] },
    { h: { fr: 'Directeur de la publication', en: 'Publication director' }, p: [{ fr: '[[À COMPLÉTER : nom]]', en: '[[TO COMPLETE: name]]' }] },
    { h: { fr: 'Hébergeur', en: 'Host' }, p: [{ fr: '[[À COMPLÉTER : nom, adresse et téléphone de l’hébergeur du serveur]]', en: '[[TO COMPLETE: name, address and phone number of the server host]]' }] },
    { h: { fr: 'Crédits', en: 'Credits' }, p: [
      { fr: 'Police Archivo, © The Archivo Project Authors, licence SIL Open Font License 1.1 (/fonts/OFL.txt). Les images et musiques sont produites avec l’aide d’outils d’intelligence artificielle, puis choisies et retouchées par l’éditeur.', en: 'Archivo typeface, © The Archivo Project Authors, SIL Open Font License 1.1 (/fonts/OFL.txt). Images and music are produced with the help of artificial intelligence tools, then selected and edited by the publisher.' },
      { fr: 'Les tanks, insignes et factions du jeu sont imaginaires.', en: 'The tanks, badges and factions in the game are fictional.' },
    ] },
  ],
};
