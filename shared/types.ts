export type NavSection =
  | 'home'
  | 'chat'
  | 'live-voice'
  | 'vibe-code'
  | 'files'
  | 'website'
  | 'companion'
  | 'agents'
  | 'research'
  | 'memory'
  | 'skills'
  | 'automation'
  | 'profile'
  | 'settings';

export type MoodMode =
  | 'adaptive'
  | 'focused'
  | 'relaxed'
  | 'direct'
  | 'learning'
  | 'brainstorming'
  | 'professional'
  | 'calm';

export type TaskRouteCategory =
  | 'simple_chat'
  | 'general_knowledge'
  | 'coding'
  | 'deep_reasoning'
  | 'research'
  | 'vision'
  | 'voice';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type MemoryLayer =
  | 'working'
  | 'episodic'
  | 'semantic'
  | 'procedural'
  | 'project';

export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export interface GroundingCitation {
  title: string;
  uri: string;
  domain?: string;
}

export interface AttachmentPayload {
  name: string;
  mimeType: string;
  dataBase64: string;
  sizeBytes: number;
}

export interface RoutingDecision {
  category: TaskRouteCategory;
  model: string;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';
  usedSearch: boolean;
  reason: string;
  estimatedTokens: number;
  latencyMs?: number;
  provider?: 'gemini' | 'openrouter' | 'local';
  keyLabel?: string;
  fallbackChain?: string[];
}

export type PersonalityStyle =
  | 'professional'
  | 'casual'
  | 'empathetic'
  | 'technical'
  | 'concise'
  | 'playful';

export type EmotionalState =
  | 'neutral'
  | 'stressed'
  | 'excited'
  | 'frustrated'
  | 'curious'
  | 'focused'
  | 'tired'
  | 'reflective';

export interface ToneAdaptationSnapshot {
  id: string;
  emotionalState: EmotionalState;
  detectedContext: string;
  recommendedStyle: PersonalityStyle;
  mappedMood: MoodMode;
  confidence: number;
  rationale: string;
  styleDirective: string;
  source: 'chat' | 'live-voice' | 'manual';
  updatedAt: string;
}

export interface TonePersonalityConfig {
  autoAdapt: boolean;
  lockedStyle: PersonalityStyle | null;
  empathyBoost: boolean;
  currentSnapshot: ToneAdaptationSnapshot | null;
  history: ToneAdaptationSnapshot[];
}

export interface SharedArtifact {
  id: string;
  slug: string;
  sourceType: 'project' | 'vibe-code' | 'research' | 'website-item';
  sourceId: string;
  title: string;
  summary: string;
  markdownSummary: string;
  socialSnippet: string;
  hashtags: string[];
  demoUrl?: string;
  repoUrl?: string;
  authorName: string;
  authorHandle?: string;
  metadata?: {
    modelUsed?: string;
    languageStack?: string;
    citationStyle?: string;
    citationCount?: number;
    filesCount?: number;
    tags?: string[];
  };
  createdAt: string;
  views: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  moodUsed?: MoodMode;
  routing?: RoutingDecision;
  citations?: GroundingCitation[];
  attachments?: Array<{ name: string; mimeType: string; previewDataUrl?: string }>;
  memoryExtracted?: string[];
  activeSkillsUsed?: string[];
  toneAdaptation?: ToneAdaptationSnapshot;
}

export interface Conversation {
  id: string;
  title: string;
  projectId: string | null;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ProjectWorkspace {
  id: string;
  name: string;
  summary: string;
  status: 'active' | 'paused' | 'completed';
  updatedAt: string;
  goal: string;
  repoUrl?: string;
  tags: string[];
}

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  specialty: string;
  model: string;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';
  tools: string[];
  enabled: boolean;
  riskCeiling: RiskLevel;
}

export type HarnessStageId =
  | 'intent'
  | 'context'
  | 'plan'
  | 'permission'
  | 'execute'
  | 'verify'
  | 'memory';

export interface HarnessStepLog {
  id: string;
  stage: HarnessStageId;
  agentId: string;
  agentName: string;
  title: string;
  status: 'pending' | 'running' | 'awaiting_approval' | 'completed' | 'failed';
  detail: string;
  output?: string;
  citations?: GroundingCitation[];
  durationMs?: number;
  riskLevel: RiskLevel;
}

export interface HarnessRun {
  id: string;
  objective: string;
  projectId: string | null;
  status: 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled';
  createdAt: string;
  completedAt?: string;
  selectedAgents: string[];
  steps: HarnessStepLog[];
  finalDeliverable?: string;
  verificationSummary?: string;
  verificationPassed?: boolean;
  citations: GroundingCitation[];
}

export interface ResearchReport {
  id: string;
  question: string;
  scope: string;
  citationStyle: 'APA 7' | 'IEEE' | 'Markdown';
  urlsAnalyzed: string[];
  createdAt: string;
  methodology: string;
  executiveSummary: string;
  markdownBody: string;
  limitations: string;
  verificationStatus: 'Verified against live web sources' | 'Partial verification';
  citations: GroundingCitation[];
  modelUsed: string;
}

export interface MemoryItem {
  id: string;
  layer: MemoryLayer;
  title: string;
  content: string;
  source: string;
  confidence: number;
  projectId?: string | null;
  updatedAt: string;
  pinned: boolean;
}

export interface GraphNode {
  id: string;
  label: string;
  kind: 'user' | 'project' | 'technology' | 'decision' | 'agent' | 'tool';
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
}

export interface SkillItem {
  id: string;
  slug: string;
  name: string;
  category: 'engineering' | 'research' | 'productivity' | 'security' | 'system';
  description: string;
  activationCriteria: string;
  instructions: string;
  safetyConstraints: string;
  version: string;
  license: string;
  sourceRepo?: string;
  enabled: boolean;
}

export interface McpServerItem {
  id: string;
  name: string;
  endpoint: string;
  transport: 'stdio' | 'sse' | 'streamable-http';
  scope: 'local' | 'remote';
  status: 'connected' | 'disabled' | 'requires_approval';
  riskLevel: RiskLevel;
  description: string;
  tools: Array<{ name: string; risk: RiskLevel; allowed: boolean; description: string }>;
  lastCheckedAt: string;
}

export interface AutomationJob {
  id: string;
  name: string;
  schedule: string;
  intervalMinutes?: number;
  triggerType: 'schedule' | 'event' | 'watcher';
  agentId: string;
  prompt: string;
  enabled: boolean;
  lastRunAt?: string;
  lastOutput?: string;
  lastStatus?: 'idle' | 'running' | 'completed' | 'failed';
  citations?: GroundingCitation[];
}

export interface ApprovalRequest {
  id: string;
  actionTitle: string;
  toolName: string;
  requestedByAgent: string;
  riskLevel: RiskLevel;
  rationale: string;
  commandPreview: string;
  status: 'pending' | 'approved' | 'denied';
  createdAt: string;
  resolvedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  riskLevel: RiskLevel;
  outcome: 'allowed' | 'approved' | 'blocked' | 'completed' | 'error';
  detail: string;
}

export interface DeviceNode {
  id: string;
  name: string;
  platform: 'Linux Desktop' | 'Web Command Center' | 'Android Companion' | 'iOS Companion';
  transport: string;
  status: 'online' | 'standby' | 'offline';
  capabilities: string[];
  permissionsMode: 'read_only' | 'approved_actions' | 'sandboxed_operator';
  lastSeen: string;
}

export interface WorkspaceNode {
  id: string;
  parentId: string | null;
  name: string;
  kind: 'folder' | 'file';
  content?: string;
  language?: string;
  mimeType?: string;
  dataUrl?: string;
  updatedAt: string;
  sizeBytes: number;
}

export type WebsiteItemKind = 'project' | 'article' | 'media' | 'document' | 'code';

export interface WebsiteContentItem {
  id: string;
  title: string;
  kind: WebsiteItemKind;
  summary: string;
  body?: string;
  coverImageUrl?: string;
  liveUrl?: string;
  repoUrl?: string;
  sourceFileId?: string | null;
  fileMimeType?: string;
  fileDataUrl?: string;
  tags: string[];
  featured: boolean;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebsiteConfig {
  siteTitle: string;
  tagline: string;
  heroIntro: string;
  accentColor: 'sapphire' | 'emerald' | 'violet' | 'amber';
  showSocials: boolean;
  showContactEmail: boolean;
}

export interface FreeModelInfo {
  id: string;
  name: string;
  provider: 'Gemini Latest' | 'Gemini Free' | 'OpenRouter Free' | 'OpenCode Open-Source';
  contextLength: number;
  capabilities: string[];
  isFree: boolean;
  tier?: 'free' | 'latest-pro';
  category?: 'chat' | 'coding' | 'reasoning' | 'voice' | 'multimodal';
  updatedAt: string;
}

export type ByokProvider = 'gemini' | 'openrouter';

export type ByokKeyStatus = 'untested' | 'valid' | 'quota_limited' | 'invalid';

export interface ByokKeySummary {
  id: string;
  provider: ByokProvider;
  label: string;
  maskedKey: string;
  enabled: boolean;
  priority: number;
  status: ByokKeyStatus;
  lastValidatedAt?: string;
  lastLatencyMs?: number;
  lastError?: string;
  cooldownUntil?: string;
  requestsServed: number;
  source: 'byok' | 'env';
}

export interface ByokConfigSummary {
  geminiKeyCount: number;
  activeGeminiKeys: number;
  openRouterConfigured: boolean;
  envGeminiConfigured: boolean;
  envOpenRouterConfigured: boolean;
  keys: ByokKeySummary[];
}

export interface ByokValidationResult {
  id: string;
  provider: ByokProvider;
  label: string;
  status: ByokKeyStatus;
  latencyMs: number;
  message: string;
  modelsVerified?: string[];
}

export type ReasoningProfile = 'adaptive' | 'fast' | 'balanced' | 'deep';

export interface HybridRoutingSettings {
  autoRouteByQuery: boolean;
  preferLatestGeminiPro: boolean;
  enableMultiKeyRotation: boolean;
  enableOpenRouterFallback: boolean;
  enableLocalWebGpuFallback: boolean;
  preferredOpenRouterModel: string;
  reasoningProfile: ReasoningProfile;
}

export interface RoutingPreviewResult {
  query: string;
  decision: RoutingDecision;
  fallbackChain: string[];
  activePoolSummary: string;
}

export interface UpdateCheckState {
  appVersion: string;
  latestAppVersion: string;
  lastCheckedAt: string | null;
  updateAvailable: boolean;
  notes: string;
  freeModels: FreeModelInfo[];
}

export interface ReminderItem {
  id: string;
  title: string;
  dueAt: string;
  repeat: 'none' | 'daily' | 'weekly';
  completed: boolean;
  triggered: boolean;
  source: 'manual' | 'voice';
  createdAt: string;
}

export type UrgencyLevel = 'low' | 'medium' | 'high' | 'critical';

export interface SandboxMessage {
  id: string;
  channel: 'email' | 'message';
  sender: string;
  subject: string;
  body: string;
  receivedAt: string;
  read: boolean;
  aiSummary?: string;
  urgency?: UrgencyLevel;
  urgencyScore?: number;
  urgencyReason?: string;
  externalId?: string;
  sourceName?: string;
}

export interface MessagePollSource {
  id: string;
  name: string;
  channel: 'email' | 'message';
  endpointUrl: string;
  authHeaderName?: string;
  authEnvVar?: string;
  hasAuthToken: boolean;
  intervalSeconds: number;
  enabled: boolean;
  lastPolledAt?: string;
  lastStatus?: 'idle' | 'ok' | 'error';
  lastError?: string;
  itemsImportedCount: number;
}

export interface ScheduledNotification {
  id: string;
  title: string;
  body: string;
  urgency: UrgencyLevel;
  sourceChannel: 'email' | 'message' | 'reminder';
  sourceMessageId?: string;
  scheduledFor: string;
  delivered: boolean;
  dismissed: boolean;
  rationale: string;
  createdAt: string;
}

export interface PrivacyConsentSettings {
  sandboxLocked: boolean;
  allowBackgroundListening: boolean;
  allowCamera: boolean;
  allowReminders: boolean;
  allowInboxAnalysis: boolean;
  allowActivityLog: boolean;
  stealthGameMode: boolean;
}

export interface VibeCodeProposedChange {
  fileId?: string;
  path: string;
  action: 'create' | 'update';
  content: string;
  reason: string;
}

export type VibeLanguageStack =
  | 'fullstack'
  | 'python'
  | 'java'
  | 'flutter'
  | 'typescript'
  | 'react'
  | 'go'
  | 'rust'
  | 'sql';

export type VibeToolingMode =
  | 'implement'
  | 'architect'
  | 'debug'
  | 'refactor'
  | 'test';

export interface VibeCodeRun {
  id: string;
  prompt: string;
  modelUsed: string;
  languageStack?: VibeLanguageStack;
  toolingMode?: VibeToolingMode;
  plan: string[];
  summary: string;
  proposedChanges: VibeCodeProposedChange[];
  applied: boolean;
  createdAt: string;
}

export interface ModelUsageBucket {
  model: string;
  runtime: 'cloud' | 'local';
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  avgLatencyMs: number;
  lastUsedAt: string;
}

export interface UsageEventItem {
  id: string;
  model: string;
  runtime: 'cloud' | 'local';
  category: 'chat' | 'coding' | 'research' | 'voice' | 'vision' | 'triage' | 'agents';
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  latencyMs: number;
  timestamp: string;
}

export interface UsageMetricsState {
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  cloudRequests: number;
  localRequests: number;
  offlineQueueSyncedCount: number;
  byModel: Record<string, ModelUsageBucket>;
  byCategory: Record<string, { requests: number; totalTokens: number }>;
  recentEvents: UsageEventItem[];
}

export type SocialPlatform =
  | 'github'
  | 'x'
  | 'linkedin'
  | 'instagram'
  | 'youtube'
  | 'discord'
  | 'tiktok'
  | 'threads'
  | 'telegram'
  | 'website';

export interface SocialConnection {
  id: string;
  platform: SocialPlatform;
  label: string;
  handle: string;
  url: string;
  connected: boolean;
  verifiedViaOAuth?: boolean;
  connectedAt?: string;
}

export interface GitHubAccount {
  connected: boolean;
  login: string;
  name: string;
  avatarUrl: string;
  profileUrl: string;
  bio: string;
  publicRepos: number;
  followers: number;
  email?: string;
  connectedAt: string;
}

export interface UserProfile {
  name: string;
  handle: string;
  email: string;
  role: string;
  bio: string;
  location: string;
  website: string;
  avatarUrl: string;
  workingStyle: string;
}

export type AiOperationMode = 'cloud-first' | 'hybrid' | 'offline-only';

export interface SamaySettings {
  theme: 'light' | 'dark';
  aiOperationMode: AiOperationMode;
  localModelId: string;
  defaultMood: MoodMode;
  voiceName: VoiceName;
  voiceLanguage: 'English' | 'Nepali' | 'Hindi' | 'Multilingual';
  autoSpeakReplies: boolean;
  enableWebSearchInChat: boolean;
  maxConcurrentAgents: number;
  contextTokenBudget: number;
  requireApprovalForMediumRisk: boolean;
  routingModels: {
    fast: string;
    standard: string;
    coding: string;
    research: string;
    voice: string;
  };
  hybridRouting: HybridRoutingSettings;
  userProfile: UserProfile;
}

export interface SamayState {
  activeProjectId: string | null;
  projects: ProjectWorkspace[];
  conversations: Conversation[];
  files: WorkspaceNode[];
  agents: AgentProfile[];
  harnessRuns: HarnessRun[];
  researchReports: ResearchReport[];
  memories: MemoryItem[];
  graph: {
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
  skills: SkillItem[];
  mcpServers: McpServerItem[];
  automations: AutomationJob[];
  approvals: ApprovalRequest[];
  auditLogs: AuditLogEntry[];
  devices: DeviceNode[];
  socials: SocialConnection[];
  githubAccount: GitHubAccount | null;
  websiteConfig: WebsiteConfig;
  websiteItems: WebsiteContentItem[];
  updateState: UpdateCheckState;
  reminders: ReminderItem[];
  sandboxInbox: SandboxMessage[];
  pollSources: MessagePollSource[];
  pollingEnabled: boolean;
  notifications: ScheduledNotification[];
  privacyConsent: PrivacyConsentSettings;
  vibeCodeRuns: VibeCodeRun[];
  usageMetrics: UsageMetricsState;
  toneProfile: TonePersonalityConfig;
  sharedArtifacts: SharedArtifact[];
  settings: SamaySettings;
}
