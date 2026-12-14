export interface BookVersionInfo {
  version: 'v1' | 'v2';
}

export interface RecentState {
  lastProjectDir?: string;
  recentProjects: string[];
  preferredVersion?: 'v1' | 'v2';
  freshStart?: boolean;
}


export interface DiscoveredProject {
  path: string;
  name: string;
  hasStatus: boolean;
  hasDrafts: boolean;
  hasBriefs: boolean;
  draftCount: number;
  currentStage: string;
}


export type CheckIssueCategory = 'error' | 'ai_flavor' | 'hook' | 'term' | 'long_sentence' | 'other';

export interface CheckIssue {
  level: 'ERROR' | 'WARNING' | 'INFO';
  category?: CheckIssueCategory;
  text: string;
  fileName?: string;
  lineNo?: number;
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


export interface BuildStepResult {
  step: string;
  ok: boolean;
  exitCode: number;
  outputPath?: string;
  sizeBytes?: number;
  stdout: string;
  stderr: string;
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



