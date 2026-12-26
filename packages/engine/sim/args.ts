/** Lecture des options `--nom valeur` des outils du simulateur. */
export function readArgs(argv: readonly string[], known: readonly string[]) {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(argv[i]!);
    if (!m) throw new Error(`argument inconnu : ${argv[i]}`);
    const next = argv[i + 1];
    args.set(m[1]!, m[2] ?? (next !== undefined && !next.startsWith('--') ? (i++, next) : 'true'));
  }
  for (const key of args.keys()) if (!known.includes(key)) throw new Error(`option inconnue : --${key} (${known.join(', ')})`);
  const number = (key: string, fallback: number, min: number, max: number): number => {
    const n = Number(args.get(key) ?? fallback);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${key} attend un entier de ${min} à ${max}`);
    return n;
  };
  return { args, number };
}
