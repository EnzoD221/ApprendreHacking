import { createHash } from 'node:crypto';
import type { SastSeverity } from '@mjh/shared';

/**
 * Moteur SAST pédagogique : règles par motifs + analyse de « teinte » (taint) simplifiée, ligne à ligne.
 *
 * - Sources : entrées contrôlées par l'utilisateur (request.args, req.query, $_GET, paramètres de route…).
 * - Propagation : une variable affectée à partir d'une source ou d'une variable teintée devient teintée.
 * - Assainisseurs : int(), secure_filename(), shlex.quote(), path.basename()… suppriment la teinte.
 * - Puits (sinks) : execute(), subprocess(shell=True), open(), eval()… → finding.
 *
 * Volontairement imparfait, comme les vrais outils : il produit des faux positifs (constantes, fichiers
 * d'exemple) que l'apprenant doit trier. Aucune exécution du code analysé : lecture de texte uniquement.
 */

export type SastLanguage = 'python' | 'javascript' | 'php' | 'text';

export interface SastRule {
  id: string;
  title: string;
  cwe: string;
  owasp: string;
  severity: SastSeverity;
  languages: SastLanguage[];
  /** Motif du puits, évalué sur chaque ligne (hors commentaires). */
  sink: RegExp;
  /** La ligne doit-elle contenir une donnée teintée ? « optional » : confiance réduite sinon. */
  taint: 'required' | 'optional' | 'none';
  /** Condition supplémentaire sur la ligne (ex. construction dynamique de la requête). */
  also?: RegExp;
  /** Si la ligne correspond, la règle ne s'applique pas (ex. requête paramétrée). */
  unless?: RegExp;
  message: string;
  remediation: string;
}

export interface RawFinding {
  id: string;
  rule: SastRule;
  file: string;
  line: number;
  snippet: string;
  confidence: 'low' | 'medium' | 'high';
  tainted: string[];
}

export function detectLanguage(file: string): SastLanguage {
  if (/\.py$/i.test(file)) return 'python';
  if (/\.(m?js|cjs|ts)$/i.test(file)) return 'javascript';
  if (/\.php$/i.test(file)) return 'php';
  return 'text';
}

const SOURCES: Record<SastLanguage, RegExp> = {
  python:
    /\brequest\.(args|form|values|json|cookies|headers|files|data|get_json\(\))|\binput\(|\bsys\.argv/,
  javascript: /\breq\.(query|params|body|headers|cookies)\b|\bprocess\.argv\b/,
  php: /\$_(GET|POST|REQUEST|COOKIE|SERVER|FILES)\b/,
  text: /$^/,
};

const SANITIZERS =
  /\b(int|float|secure_filename|shlex\.quote|escape|html\.escape|quote_plus|parseInt|Number|path\.basename|encodeURIComponent|intval|htmlspecialchars|basename)\s*\(/;

const ASSIGN: Record<SastLanguage, RegExp> = {
  python: /^\s*([A-Za-z_]\w*)\s*(?::\s*[\w[\], ]+)?=(?!=)\s*(.+)$/,
  javascript: /^\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s*=(?!=)\s*(.+)$/,
  php: /^\s*\$([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/,
  text: /$^/,
};

/** Destructuration JS : const { a, b } = req.query */
const JS_DESTRUCT = /^\s*(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(.+)$/;

function isComment(line: string, lang: SastLanguage): boolean {
  const t = line.trim();
  if (lang === 'python') return t.startsWith('#');
  return (
    t.startsWith('//') ||
    t.startsWith('*') ||
    t.startsWith('/*') ||
    (lang === 'php' && t.startsWith('#'))
  );
}

function identifiers(expr: string, lang: SastLanguage): string[] {
  const re = lang === 'php' ? /\$([A-Za-z_]\w*)/g : /\b([A-Za-z_$][\w$]*)\b/g;
  return [...expr.matchAll(re)].map((m) => m[1]!);
}

/** Calcule, ligne par ligne, l'ensemble des variables teintées connues AVANT chaque ligne. */
function taintMap(lines: string[], lang: SastLanguage): Set<string>[] {
  const tainted = new Set<string>();
  const before: Set<string>[] = [];
  let routeParams: string[] = [];
  for (const line of lines) {
    before.push(new Set(tainted));
    if (isComment(line, lang)) continue;
    // Flask : @app.route("/users/<user_id>") → les paramètres de la vue sont contrôlés par le client.
    if (lang === 'python') {
      const route = /@\w+\.(route|get|post|put|delete)\(\s*["']([^"']+)["']/.exec(line);
      if (route?.[2]) routeParams = [...route[2].matchAll(/<(?:\w+:)?(\w+)>/g)].map((m) => m[1]!);
      const def = /^\s*def\s+\w+\(([^)]*)\)/.exec(line);
      if (def) {
        for (const p of def[1]!.split(',').map((x) => x.split(/[:=]/)[0]!.trim())) {
          if (routeParams.includes(p)) tainted.add(p);
        }
        routeParams = [];
      }
    }
    const src = SOURCES[lang];
    const hasTaint = (expr: string) =>
      src.test(expr) || identifiers(expr, lang).some((id) => tainted.has(id));
    if (lang === 'javascript') {
      const d = JS_DESTRUCT.exec(line);
      if (d) {
        const names = d[1]!
          .split(',')
          .map((x) => x.split(':').pop()!.split('=')[0]!.trim())
          .filter(Boolean);
        for (const n of names) {
          if (hasTaint(d[2]!) && !SANITIZERS.test(d[2]!)) tainted.add(n);
          else tainted.delete(n);
        }
        continue;
      }
    }
    const m = ASSIGN[lang].exec(line);
    if (m?.[1] && m[2] !== undefined) {
      const [, name, expr] = m;
      if (hasTaint(expr) && !SANITIZERS.test(expr)) tainted.add(name);
      else tainted.delete(name);
    }
  }
  return before;
}

export function findingId(ruleId: string, file: string, line: number, snippet: string): string {
  return createHash('sha1')
    .update(`${ruleId}|${file}|${line}|${snippet.trim()}`)
    .digest('hex')
    .slice(0, 12);
}

export function scanSource(file: string, code: string, rules: SastRule[]): RawFinding[] {
  const lang = detectLanguage(file);
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const taints = taintMap(lines, lang);
  const findings: RawFinding[] = [];
  lines.forEach((line, i) => {
    if (isComment(line, lang) || line.length > 2000) return;
    for (const rule of rules) {
      if (!rule.languages.includes(lang)) continue;
      if (!rule.sink.test(line)) continue;
      if (rule.also && !rule.also.test(line)) continue;
      if (rule.unless?.test(line)) continue;
      const taintedHere = identifiers(line, lang).filter((id) => taints[i]!.has(id));
      const direct = SOURCES[lang].test(line);
      const isTainted = direct || taintedHere.length > 0;
      if (rule.taint === 'required' && !isTainted) continue;
      const confidence = rule.taint === 'none' ? 'medium' : isTainted ? 'high' : 'low';
      findings.push({
        id: findingId(rule.id, file, i + 1, line),
        rule,
        file,
        line: i + 1,
        snippet: line.trim().slice(0, 300),
        confidence,
        tainted: [...new Set(taintedHere)],
      });
    }
  });
  return findings;
}

/* ---------- Règles ---------- */

const A03 = 'A03:2021 – Injection';
const A01 = 'A01:2021 – Contrôle d’accès défaillant';
const A02 = 'A02:2021 – Défaillances cryptographiques';
const A05 = 'A05:2021 – Mauvaise configuration de sécurité';
const A07 = 'A07:2021 – Identification et authentification';
const A08 = 'A08:2021 – Intégrité des logiciels et des données';
const A10 = 'A10:2021 – SSRF';

export const SAST_RULES: SastRule[] = [
  {
    id: 'MJH-SQLI-001',
    title: 'Requête SQL construite dynamiquement',
    cwe: 'CWE-89',
    owasp: A03,
    severity: 'critical',
    languages: ['python'],
    sink: /\.(execute|executemany|raw)\s*\(/,
    also: /\bf["']|["']\s*%\s*[(\w]|["']\s*\+|\.format\s*\(/,
    taint: 'optional',
    message:
      "La requête SQL est assemblée par interpolation de chaîne. Si une donnée contrôlée par l'utilisateur y entre, elle peut modifier la structure de la requête.",
    remediation:
      'Utiliser une requête paramétrée : cursor.execute("SELECT … WHERE id = %s", (user_id,)). Ne jamais formater du SQL avec f-string, % ou +.',
  },
  {
    id: 'MJH-SQLI-002',
    title: 'Requête SQL construite dynamiquement',
    cwe: 'CWE-89',
    owasp: A03,
    severity: 'critical',
    languages: ['javascript'],
    sink: /\.(query|execute|raw)\s*\(/,
    also: /`[^`]*\$\{|["']\s*\+/,
    taint: 'optional',
    message: 'La requête SQL est assemblée par concaténation ou gabarit `${}`.',
    remediation:
      'Requête paramétrée : db.query("SELECT … WHERE id = ?", [id]) ou un ORM avec liaisons de paramètres.',
  },
  {
    id: 'MJH-SQLI-003',
    title: 'Requête SQL construite avec une entrée utilisateur',
    cwe: 'CWE-89',
    owasp: A03,
    severity: 'critical',
    languages: ['php'],
    sink: /\b(mysqli_query|mysql_query|->query)\s*\(/,
    also: /\.\s*\$|"[^"]*\$\w+/,
    taint: 'optional',
    message: 'La chaîne SQL concatène des variables PHP.',
    remediation:
      'PDO avec requêtes préparées : $stmt = $pdo->prepare("… WHERE id = ?"); $stmt->execute([$id]);',
  },
  {
    id: 'MJH-CMDI-001',
    title: 'Exécution de commande système avec une entrée utilisateur',
    cwe: 'CWE-78',
    owasp: A03,
    severity: 'critical',
    languages: ['python'],
    sink: /\b(os\.system|os\.popen|subprocess\.(run|call|Popen|check_output|check_call))\s*\(/,
    unless: /shell\s*=\s*False/,
    taint: 'required',
    message:
      "Une donnée contrôlée par l'utilisateur atteint un interpréteur de commandes : les métacaractères (; | && $()) permettent d'exécuter d'autres commandes.",
    remediation:
      'Éviter le shell : subprocess.run(["ping", "-c", "1", host], shell=False) avec une liste d\'arguments, et valider l\'entrée par liste blanche (ex. ipaddress.ip_address).',
  },
  {
    id: 'MJH-CMDI-002',
    title: 'Exécution de commande système avec une entrée utilisateur',
    cwe: 'CWE-78',
    owasp: A03,
    severity: 'critical',
    languages: ['javascript', 'php'],
    sink: /\b(exec|execSync|spawnSync|system|shell_exec|passthru|popen)\s*\(/,
    taint: 'required',
    message: "Une donnée contrôlée par l'utilisateur est passée à un shell.",
    remediation:
      "Utiliser execFile / spawn avec un tableau d'arguments (sans shell) et valider l'entrée par liste blanche.",
  },
  {
    id: 'MJH-PATH-001',
    title: 'Chemin de fichier contrôlé par l’utilisateur (path traversal)',
    cwe: 'CWE-22',
    owasp: A01,
    severity: 'high',
    languages: ['python'],
    sink: /\b(open|send_file|send_from_directory|os\.path\.join)\s*\(/,
    taint: 'required',
    message:
      'Le chemin ouvert dépend d’une entrée utilisateur : « ../ » permet de sortir du dossier prévu.',
    remediation:
      'Assainir avec werkzeug.utils.secure_filename, puis vérifier que os.path.realpath(chemin) reste sous le dossier autorisé.',
  },
  {
    id: 'MJH-PATH-002',
    title: 'Chemin de fichier contrôlé par l’utilisateur (path traversal)',
    cwe: 'CWE-22',
    owasp: A01,
    severity: 'high',
    languages: ['javascript', 'php'],
    sink: /\b(sendFile|readFile|readFileSync|createReadStream|path\.join|include|require_once|file_get_contents)\s*\(/,
    taint: 'required',
    message: 'Le chemin de fichier dépend d’une entrée utilisateur.',
    remediation:
      'path.resolve(BASE, nom) puis vérifier que le résultat commence par BASE + path.sep ; ou utiliser une table d’identifiants autorisés.',
  },
  {
    id: 'MJH-CODE-001',
    title: 'Évaluation dynamique de code',
    cwe: 'CWE-95',
    owasp: A03,
    severity: 'critical',
    languages: ['python', 'javascript', 'php'],
    sink: /(?<![\w.])(eval|exec|new Function|setTimeout\s*\(\s*["'`])\s*\(/,
    taint: 'optional',
    message: 'Du code est construit et évalué à l’exécution.',
    remediation:
      'Supprimer eval/exec. Pour des données, utiliser un parseur (JSON.parse, ast.literal_eval).',
  },
  {
    id: 'MJH-SSRF-001',
    title: 'Requête sortante vers une URL contrôlée par l’utilisateur (SSRF)',
    cwe: 'CWE-918',
    owasp: A10,
    severity: 'high',
    languages: ['python', 'javascript'],
    sink: /\b(requests\.(get|post|put|request)|urllib\.request\.urlopen|fetch|axios\.(get|post)|http\.get)\s*\(/,
    taint: 'required',
    message:
      "Le serveur émet une requête vers une URL fournie par l'utilisateur : accès possible au réseau interne ou aux métadonnées cloud.",
    remediation:
      "Liste blanche d'hôtes, résolution DNS puis refus des plages privées / link-local (169.254.169.254), pas de redirections automatiques.",
  },
  {
    id: 'MJH-DESER-001',
    title: 'Désérialisation non sûre',
    cwe: 'CWE-502',
    owasp: A08,
    severity: 'high',
    languages: ['python'],
    sink: /\b(pickle\.loads?|yaml\.load|marshal\.loads)\s*\(/,
    unless: /SafeLoader|safe_load/,
    taint: 'optional',
    message: 'La désérialisation de données non fiables peut exécuter du code (pickle, yaml.load).',
    remediation:
      'Utiliser json ou yaml.safe_load ; ne jamais dépickler des données venant du réseau.',
  },
  {
    id: 'MJH-XSS-001',
    title: 'Réponse HTML construite avec une entrée utilisateur (XSS)',
    cwe: 'CWE-79',
    owasp: A03,
    severity: 'medium',
    languages: ['javascript', 'python', 'php'],
    sink: /\b(res\.send|res\.write|render_template_string|Markup|echo|print)\s*\(?/,
    also: /`[^`]*\$\{|["']\s*\+|\bf["']|\.\s*\$|<\w+/,
    taint: 'required',
    message: 'Une entrée utilisateur est insérée sans échappement dans du HTML.',
    remediation:
      'Utiliser un moteur de gabarits avec échappement automatique, ou échapper explicitement (html.escape, htmlspecialchars).',
  },
  {
    id: 'MJH-SECRET-001',
    title: 'Secret codé en dur',
    cwe: 'CWE-798',
    owasp: A07,
    severity: 'high',
    languages: ['python', 'javascript', 'php', 'text'],
    sink: /\b[\w$]*(password|passwd|secret|api_?key|token|private_?key)[\w$]*\s*[:=]\s*["'][^"'\s]{8,}["']/i,
    unless: /(os\.environ|getenv|process\.env)/,
    taint: 'none',
    message:
      'Une valeur ressemblant à un secret est écrite dans le code source (et donc dans l’historique Git).',
    remediation:
      'Lire le secret depuis l’environnement ou un coffre (Vault, gestionnaire de secrets), le révoquer et le régénérer s’il a été publié.',
  },
  {
    id: 'MJH-CRYPTO-001',
    title: 'Fonction de hachage faible',
    cwe: 'CWE-328',
    owasp: A02,
    severity: 'medium',
    languages: ['python', 'javascript', 'php'],
    sink: /\b(hashlib\.(md5|sha1)|createHash\(\s*["'](md5|sha1)["']|md5|sha1)\s*\(/,
    taint: 'none',
    message:
      'MD5 / SHA-1 sont rapides et cassés : inadaptés au stockage de mots de passe ou aux signatures.',
    remediation:
      'Mots de passe : argon2id, scrypt ou bcrypt (avec sel). Intégrité : SHA-256 minimum, HMAC pour l’authenticité.',
  },
  {
    id: 'MJH-RAND-001',
    title: 'Générateur aléatoire non cryptographique',
    cwe: 'CWE-338',
    owasp: A02,
    severity: 'medium',
    languages: ['python', 'javascript'],
    sink: /\b(Math\.random\(\)|random\.(random|randint|choice)\s*\()/,
    taint: 'none',
    message:
      'Ce générateur est prévisible : inadapté aux jetons, mots de passe temporaires ou identifiants de session.',
    remediation:
      'Utiliser secrets.token_urlsafe() (Python) ou crypto.randomBytes / crypto.randomUUID() (Node).',
  },
  {
    id: 'MJH-CONF-001',
    title: 'Mode debug activé',
    cwe: 'CWE-489',
    owasp: A05,
    severity: 'medium',
    languages: ['python', 'javascript'],
    sink: /(\.run\(.*debug\s*=\s*True|DEBUG\s*=\s*True)/,
    taint: 'none',
    message:
      'Le mode debug expose des traces détaillées, voire une console interactive (Werkzeug).',
    remediation:
      'Désactiver le debug en production (variable d’environnement), journaliser côté serveur sans exposer les traces.',
  },
];
