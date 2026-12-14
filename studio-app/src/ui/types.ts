export interface DiscoveredProject {
  path: string;
  name: string;
  hasStatus: boolean;
  hasDrafts: boolean;
  hasBriefs: boolean;
  draftCount: number;
  currentStage: string;
}

export interface ChapterInfo {
  file: string;
  path: string;
  title: string;
  shortLabel?: string;
  chars: number;
  hasTodoMark: boolean;
  imageCount?: number;
  briefPath?: string;
  briefFile?: string;
}

export interface ToneFileMetric {
  file: string;
  chars?: number;
  fanan: number;
  concl_colon: number;
  dense_pause_sents: number;
  long_attr_sents: number;
  dash_per_k?: number;
  subhead_per_k?: number;
  sent_len_cv?: number | null;
  sent_len_mean?: number;
  max_link_chain: number;
  synonym_rename_candidates: number;
}

export interface ToneReportData {
  files?: ToneFileMetric[];
  totals?: {
    fanan: number;
    concl_colon: number;
    dense_pause_sents: number;
    long_attr_sents: number;
    max_link_chain: number;
    synonym_rename_candidates: number;
  };
}

export interface BookPart {
  title: string;
  chapters: string[];
  lead?: string[];
}

export type VisualTheme = 'copper' | 'business' | 'warm' | 'magazine';
export type ReviewChecklistState = Record<string, boolean>;

export interface BookMeta {
  title?: string;
  subtitle?: string;
  author?: string;
  cover?: string;
  flyleafImage?: string;
  flyleafCaption?: string;
  parts?: BookPart[];
  targetTotalChars?: number;
  minChapterChars?: number;
  maxChapterChars?: number;
  visualTheme?: VisualTheme;
  reviewChecklist?: ReviewChecklistState;
}

export interface NamingCandidate {
  title: string;
  subtitle: string;
  sellingPoint: string;
}

export interface OutlineChapterPlan {
  chapterTitle: string;
  targetChars?: number;
  matchedFile?: string;
  matchedTitle?: string;
  actualChars: number;
  status: 'missing' | 'matched' | 'under' | 'over';
  diffRatio?: number;
}

export interface OutlineComparisonResult {
  outlinePath?: string;
  hasOutline: boolean;
  totalPlanned: number;
  matchedCount: number;
  missingCount: number;
  warningCount: number;
  items: OutlineChapterPlan[];
}

export interface GlobalReplaceMatch {
  id: string;
  file: string;
  path: string;
  lineNo: number;
  beforeLine: string;
  afterLine: string;
  matchedText: string;
  replacement: string;
  ruleLabel?: string;
}

export interface BlurbPackage {
  blurb200: string;
  blurb50: string;
  authorBio100: string;
  rawMarkdown: string;
  path: string;
  exists: boolean;
}

export interface ProjectAuditResult {
  orphanCitations: Array<{ citeId: string; file: string; lineNo: number; snippet: string }>;
  unusedSources: Array<{ id: string; claim: string; status: string }>;
  pendingOccurrences: Array<{ citeId: string; claim: string; file: string; lineNo: number }>;
  chapterStructures: Array<{
    file: string;
    title: string;
    chars: number;
    h2Count: number;
    quoteCount: number;
    warnCount: number;
    tableCount: number;
    figureCount: number;
    citeCount: number;
    plainStretchAlert: boolean;
  }>;
  claimsCount: number;
  hasReviewReport: boolean;
  hasReaderReport: boolean;
}

export interface ClaimEntry {
  chapter: string;
  claim: string;
  lineNo: number;
}

export interface TextSearchMatch {
  file: string;
  path: string;
  lineNo: number;
  lineText: string;
  scope: 'drafts' | 'briefs' | 'root';
}

export interface PdfInspectionResult {
  fileName: string;
  path: string;
  sizeBytes: number;
  pageCount: number;
  pageSizeText: string;
  outlines: Array<{ title: string; level: number }>;
  linkCount: number;
  fonts: string[];
  dataUrl?: string;
}

export interface EpubInspectionResult {
  fileName: string;
  path: string;
  sizeBytes: number;
  title: string;
  author: string;
  language: string;
  identifier: string;
  hasCoverImage: boolean;
  spineCount: number;
  navCount: number;
  imageCount: number;
  chapters: Array<{ idref: string; href: string }>;
}

export interface DraftSnapshotSummary {
  id: string;
  createdAt: string;
  note: string;
  scope: 'all' | 'single';
  fileCount: number;
  totalChars: number;
  files: string[];
}

export interface ProjectOverview {
  projectDir: string;
  projectName: string;
  currentStageId: string;
  lockedVersion?: 'v1' | 'v2';
  bookMeta?: BookMeta;
  namingCandidates?: NamingCandidate[];
  outlineComparison?: OutlineComparisonResult;
  status: {
    exists: boolean;
    path: string;
    parsed: Record<string, string>;
    raw: string;
  };
  artifacts: Record<string, boolean>;
  stats: {
    chapterCount: number;
    briefCount: number;
    briefCoveredChapters?: number;
    illustratedChapters?: number;
    totalChars: number;
    figCount: number;
    figsSig?: string;
    todoChapters: number;
  };
  chapters: ChapterInfo[];
  extraBriefs: Array<{ file: string; path: string; title: string }>;
  wordlists: {
    terms: { exists: boolean; count: number };
    banned: { exists: boolean; count: number };
    roster: { exists: boolean; count: number };
    required: { exists: boolean; count: number };
    aiFlavor: { exists: boolean; count: number };
    jargon: { exists: boolean; count: number };
    sources: { exists: boolean; total: number; verified: number; pending: number; unverifiable: number };
    rosterSummary?: { exists: boolean; total: number; publicCase: number; masked: number; fictional: number; pending: number };
  };
  stageFiles?: Record<string, Array<{ label: string; path: string; exists: boolean }>>;
  toneSnapshots?: {
    before: ToneReportData | null;
    after: ToneReportData | null;
  };
  deliverables?: DeliverableFileInfo[];
}

export interface VisualImageItem {
  path: string;
  relToDrafts: string;
  relToRoot: string;
  name: string;
  location: 'figs' | 'root';
  sizeBytes: number;
  width?: number;
  height?: number;
  thumbUrl: string | null;
  usedInChapters: string[];
}

export interface VisualAssetsData {
  projectDir: string;
  images: VisualImageItem[];
  chapterCoverage: Array<{
    file: string;
    path: string;
    title: string;
    refs: Array<{ alt: string; src: string; exists: boolean }>;
  }>;
  missingRefs: Array<{ chapter: string; alt: string; src: string }>;
  coverMeta: {
    hasBookSource: boolean;
    title: string;
    subtitle: string;
    author: string;
    cover: string;
  };
}

export type CheckIssueCategory = 'error' | 'ai_flavor' | 'hook' | 'term' | 'long_sentence' | 'other';

export interface CheckIssue {
  level: 'ERROR' | 'WARNING' | 'INFO';
  category?: CheckIssueCategory;
  text: string;
  fileName?: string;
  lineNo?: number;
}

export interface CheckResult {
  version: 'v1' | 'v2';
  exitCode: number;
  passed: boolean;
  errorCount: number;
  warningCount: number;
  categoryCounts?: Record<CheckIssueCategory, number>;
  issues: CheckIssue[];
  stdout: string;
  stderr: string;
  toneReport: ToneReportData | null;
}

export interface SourceCiteBacklink {
  file: string;
  path: string;
  lineNo: number;
  count: number;
}

export interface SourceEntry {
  id: string;
  claim: string;
  source: string;
  status: string;
  lineNo: number;
  citedIn?: SourceCiteBacklink[];
}

export interface RosterEntry {
  name: string;
  firstChapter: string;
  status: string;
  note: string;
  lineNo: number;
}

export interface TermEntry {
  standard: string;
  aliases: string;
  lineNo: number;
}

export interface BannedEntry {
  pattern: string;
  isRegex: boolean;
  lineNo: number;
}

export interface RequiredEntry {
  trigger: string;
  isRegex: boolean;
  items: string;
  lineNo: number;
}

export interface EnvStatus {
  pythonCmd: string;
  pythonOk: boolean;
  pythonVersion: string;
  packages: {
    docx: boolean;
    pil: boolean;
    reportlab: boolean;
    pypdf: boolean;
  };
  pdfSkillReady: boolean;
  allReady: boolean;
  missingPackages: string[];
  installHint: string;
  checkedAt: string;
}

export interface DeliverableFileInfo {
  kind: 'docx' | 'epub' | 'html' | 'pdf_sample' | 'pdf' | 'pdf_md';
  label: string;
  exists: boolean;
  fileName?: string;
  path?: string;
  sizeBytes?: number;
  mtime?: string;
}

export interface ProjectRegistries {
  projectDir: string;
  sourcesPath: string;
  rosterPath: string;
  termsPath?: string;
  bannedPath?: string;
  requiredPath?: string;
  aiFlavorPath?: string;
  jargonPath?: string;
  sources: SourceEntry[];
  roster: RosterEntry[];
  terms?: TermEntry[];
  banned?: BannedEntry[];
  required?: RequiredEntry[];
  aiFlavor?: BannedEntry[];
  jargon?: BannedEntry[];
  envStatus?: EnvStatus;
  deliverables: DeliverableFileInfo[];
  coverCandidates: string[];
  flyleafCandidates?: string[];
  deliveryNotePath?: string;
  metaSync?: {
    hasBookSource: boolean;
    bookMetaNewer: boolean;
    missingPartLead: boolean;
  };
  defaults: {
    title: string;
    subtitle: string;
    author: string;
    slug: string;
    themes: string;
    filePrefix: string;
    cover: string;
    flyleafImage?: string;
    flyleafCaption?: string;
    visualTheme?: VisualTheme;
  };
}

export interface BuildStepResult {
  step: string;
  ok: boolean;
  exitCode: number;
  outputPath?: string;
  sizeBytes?: number;
  stdout: string;
  stderr: string;
}

export interface BuildResult {
  target: string;
  allOk: boolean;
  steps: BuildStepResult[];
  deliverables: DeliverableFileInfo[];
}

export interface PreflightCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface DeliveryPreflightResult {
  passed: boolean;
  failCount: number;
  warnCount: number;
  items: PreflightCheckItem[];
  checkedAt: string;
}

export interface DocxVerifyResult {
  ok: boolean;
  fileName: string;
  path: string;
  sizeBytes: number;
  paragraphCount: number;
  heading1Count: number;
  heading2Count: number;
  tableCount: number;
  mediaCount: number;
  expectedChapters: number | null;
  citeLeaks: string[];
  todoLeaks: string[];
  warnings: string[];
  errors: string[];
}

export interface WordlistTestMatch {
  kind: 'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon';
  rule: string;
  matchedText: string;
  start: number;
  end: number;
  suggestion?: string;
}

export interface ChapterSectionInfo {
  lineNo: number;
  heading: string;
  preview: string;
}

export interface DuplicateParagraphPair {
  fileA: string;
  pathA: string;
  lineA: number;
  snippetA: string;
  fileB: string;
  pathB: string;
  lineB: number;
  snippetB: string;
  similarity: number;
  sameFile: boolean;
}

export interface FrequentPhraseItem {
  phrase: string;
  count: number;
  chaptersCount: number;
  samples: string[];
  inWordlist: boolean;
}

export interface StyleDiagnosticsResult {
  totalParagraphs: number;
  duplicatePairs: DuplicateParagraphPair[];
  topPhrases: FrequentPhraseItem[];
  checkedAt: string;
}

export interface OralScriptAsset {
  file: string;
  path: string;
  stem: string;
  title: string;
  chars: number;
  estimatedMinutes: number;
  matchedChapter?: string;
  mtime: string;
}

export interface PromoCardAsset {
  file: string;
  path: string;
  sizeBytes: number;
  thumbUrl: string | null;
}

export interface DerivativeAssetsResult {
  oralScripts: OralScriptAsset[];
  promoCards: PromoCardAsset[];
  hasPromoKit: boolean;
  promoKitPath: string;
  totalChapters: number;
  coveredOralCount: number;
}

export interface StudioPayload {
  preferredVersion?: 'v1' | 'v2';
  discoveredProjects?: DiscoveredProject[];
  activeProject?: ProjectOverview | null;
  loadError?: string | null;
}

export const STAGES = [
  {
    id: '0',
    code: 'Stage 0',
    name: '选题立项',
    summary: '画读者画像、选题三问自检、3–5 本对标书差评拆解、题材红线评估并输出《选题立项书》。',
    gate: '门禁：用户确认《选题立项书》后进入 Stage 1。',
  },
  {
    id: '1',
    code: 'Stage 1',
    name: '书名命名',
    summary: '输出 3–5 个备选书名（主标题+副标题+一句话卖点），并在豆瓣读书/京东图书查重。',
    gate: '门禁：用户拍板书名后进入 Stage 2。',
  },
  {
    id: '2',
    code: 'Stage 2',
    name: '目录大纲',
    summary: '确定编/章全书结构、每章主旨与预计字数；解释型题材同步输出《全书理论框架说明书》。',
    gate: '门禁：用户确认目录与大纲后进入 Stage 3。',
  },
  {
    id: '3',
    code: 'Stage 3',
    name: '样章试写',
    summary: '写第 1 章 + 另选 1 章样章，确立《写作规范卡》与 terms/banned/ai_flavor/roster/sources/required 词表。',
    gate: '门禁：用户确认口吻与体例后进入 Stage 3.5。',
  },
  {
    id: '3.5',
    code: 'Stage 3.5',
    name: '章节简报',
    summary: '为每章输出一页施工简报（含钩子、论点、案例清单、衔接句，V2 含架构单/QUD/去AI动作）。',
    gate: '门禁：用户抽查 2–3 章确认后冻结简报，进入 Stage 4。',
  },
  {
    id: '4',
    code: 'Stage 4',
    name: '全稿写作',
    summary: '按简报逐章或分编并行写完全稿至 drafts/，同步登记 sources.txt 与 roster.txt，更新 STATUS.md。',
    gate: '门禁：初稿完成后直接进入 Stage 5，写作中途不打扰用户。',
  },
  {
    id: '5',
    code: 'Stage 5',
    name: '审稿质检',
    summary: '运行 check.py 清零 ERROR，全量核对引文标记，按 31 点去 AI 味手艺改前报告→改写→复测并终稿润色。',
    gate: '门禁：ERROR 清零、引文核对闭环与润色完成后进入 Stage 6。',
  },
  {
    id: '6',
    code: 'Stage 6',
    name: '五件交付',
    summary: '确认封面与配图，先出排版样张确认，再交付 DOCX + 铜金 PDF + EPUB + 精装 HTML + 交付说明。',
    gate: '门禁：样张用户确认 + PDF/HTML/EPUB 自检全部通过后交付。',
  },
];

export const ARTIFACT_ITEMS: Array<{ key: string; label: string }> = [
  { key: 'hasTopicBrief', label: '选题立项书' },
  { key: 'hasTitleList', label: '书名清单' },
  { key: 'hasOutline', label: '目录大纲' },
  { key: 'hasFramework', label: '理论框架' },
  { key: 'hasStyleCard', label: '写作规范卡' },
  { key: 'hasReviewReport', label: '审稿报告' },
  { key: 'hasDocx', label: '终稿 DOCX' },
  { key: 'hasEpub', label: 'EPUB 电子书' },
  { key: 'hasHtmlEbook', label: '精装 HTML' },
  { key: 'hasPdf', label: '铜金 PDF' },
  { key: 'hasDeliveryNote', label: '交付说明' },
];

