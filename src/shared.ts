export const GAME_PATH = 'D:\\ChatGPT\\chatgptRules\\echo-depths';
export type Status = 'Pending' | 'Running' | 'Completed' | 'Failed' | 'Paused' | 'Waiting for Credits' | 'Waiting for Approval';
export interface Log { at: string; kind: string; text: string }
export interface Task { id: string; title: string; prompt: string; status: Status; createdAt: string; updatedAt: string; logs: Log[]; threadId?: string; turnId?: string; error?: string; attempts: number }
export type Mode = 'READ ONLY' | 'WRITE WITH APPROVAL';
export type Phase = 'Idle' | 'Preparing' | 'Coding' | 'Testing' | 'Evaluating' | 'Review' | 'Applied' | 'Stopped';
export interface Change { path: string; kind: 'added' | 'modified' | 'deleted'; before?: string; after?: string; unexpected: boolean; preview: string }
export interface Review { verdict: 'Accepted' | 'Needs Review' | 'Rejected'; checks: { name: string; passed: boolean; detail: string }[]; at: string }
export interface Task { mode?: Mode; projectPath?: string; scope?: string[]; criteria?: string[]; phase?: Phase; progress?: number; runPath?: string; checkpoint?: string; changes?: Change[]; results?: TestResult[]; review?: Review; fixAttempts?: number; autoFix?: boolean; maxFixes?: number; maxMinutes?: number; deadline?: number; approvedPlan?: TestPlan; planHash?: string; applied?: boolean; history?: { at: string; phase: string; detail: string }[] }
export interface Task { sessionDeadline?:number; role?: 'DIRECTOR'|'DEVELOPER'; workflowId?: string; simulated?: boolean; startedAt?: string; endedAt?: string; directorAssessment?: DirectorAssessment }
export interface DirectorPlan { stage:string; summary:string; task:{title:string;instruction:string;scope:string[];criteria:string[]}; risks:string[]; nextTask:string; observations:{claim:string;path:string;sha256:string;quote:string}[] }
export interface DirectorAssessment { decision:'ACCEPT'|'REVISE'|'BLOCKED'; summary:string; reasons:string[]; criteria:{criterion:string;passed:boolean;evidence:string}[]; repairInstruction:string; nextTask:string }
export interface MemoryEntry { text:string; provenance:'user'|'source'|'report'|'proposal'; evidence:string; at:string }
export interface ProjectMemory { projectPath:string; name:string; description:string; stack:MemoryEntry[]; features:MemoryEntry[]; completedStages:MemoryEntry[]; currentStage:string; goals:MemoryEntry[]; futureStages:string[]; decisions:MemoryEntry[]; performance:MemoryEntry[]; issues:MemoryEntry[]; history:{taskId:string;at:string;summary:string;applied:boolean}[]; sourceDigest?:string; updatedAt:string }
export type WorkflowPhase='Idle'|'Planning'|'AwaitingDeveloper'|'Developing'|'Testing'|'Reviewing'|'AwaitingApply'|'Completed'|'Paused'|'WaitingCredits'|'Failed';
export type SimulationScenario='success'|'revision'|'credits'|'crash'|'malformed'|'blocked';
export interface Workflow { id:string;projectPath:string;simulated:boolean;scenario:SimulationScenario;phase:WorkflowPhase;summary:string;startedAt:string;endedAt?:string;deadline:number;maxTasks:number;completedTasks:number;plan?:DirectorPlan;taskId?:string;directorTaskIds:string[];error?:string;authorized?:boolean;cancelled?:boolean;simulationStep?:number }
export interface State { memories?:Record<string,ProjectMemory>; workflow?:Workflow }
export type DevelopmentMode='agent'|'guided';
export interface Settings { maxTasks?:number;developmentMode?:DevelopmentMode }
export interface Settings {selfHealingEnabled?:boolean}
export interface HealingView {repairModel?:string;rollbackAvailable?:boolean;workPaused?:boolean;request?:{id:string;purpose?:string;message:string};progress?:HealingProgress;improvement?:{opportunities:ImprovementOpportunity[];learnedProfiles:number;verifiedProfiles:number};enabled:boolean;status:{phase:string;summary:string;at:string;repairs?:number}|null;incidents:{id:string;at:string;source:string;message:string;status:string;detail?:string}[]}
export interface Snapshot {healing?:HealingView;projectBusy?:boolean;projectChanging?:boolean;devMode?:boolean}
export interface State {projectWork?:Record<string,{workflow?:Workflow;automatic?:AutomaticRun;orchestration?:DevelopmentMemory}>}
export interface Bridge {setDirectorWorkPaused(paused:boolean):Promise<void>;closeProjectSession():Promise<void>}
export interface Bridge {uiReady():Promise<void>;setSelfHealing(enabled:boolean):Promise<void>;retryHealing(id?:string):Promise<void>;rollbackDirector():Promise<void>;submitDirectorImprovement(kind:'feature'|'repair',description:string):Promise<void>;reportUiError(error:string):Promise<void>}
export interface Settings { maxAutoFixes: number; singleTask: true; autonomousLoop: false; readOnly: boolean; mode: Mode; maxMinutes: number; autoFix: boolean; projectPath: string }
export interface CreditWait { taskId: string; attempts: number; nextCheckAt: number; deadline: number; ready?: boolean }
export interface State { creditWait?: CreditWait }
export interface State { version: 1; tasks: Task[]; settings: Settings; creditBlocked: boolean; tests: TestResult[] }
export interface TestResult { name: string; passed: boolean; detail: string; at: string; status?: 'passed' | 'failed' | 'skipped'; command?: string[]; exitCode?: number; durationMs?: number; attempt?: number }
export interface Connection { connected: boolean; cliVersion: string; auth: 'chatgpt' | 'none' | 'unsupported'; limit: 'unknown' | 'available' | 'blocked'; primary?: number; secondary?: number; resetsAt?: number; message: string }
export interface UsageWindow {usedPercent:number;windowMinutes?:number;resetsAt?:number}
export interface Connection {usage?:{primary?:UsageWindow;secondary?:UsageWindow;credits?:{hasCredits:boolean;unlimited:boolean;balance?:string};plan?:string;checkedAt:string}}
export interface OpenCodeUsage {sessions:number;steps:number;cost:number;models:{id:string;steps:number;input:number;output:number;cost:number}[]}
export interface Bridge {openCodeUsage():Promise<OpenCodeUsage>;refreshUsage():Promise<void>;copyChatHandoff(text:string):Promise<void>;openUsagePage(target:'chatgpt'|'usage'|'docs'|'opencode'):Promise<void>}
export interface Approval { taskId: string; requestId: number | string; method: string; description: string; canApprove?: boolean }
export interface GitInfo { repository: boolean; root?: string; exactRoot: boolean; head?: string; branch?: string; tracked: number; staged: number; modified: number; untracked: number; conflicted: number; files: { path: string; status: string }[]; message: string; error?: string }
export interface Project { path: string; exists: boolean; git: string; gitInfo: GitInfo; plan?: TestPlan }
export interface PlannedCommand { name: string; runtime?:'native'|'node'|'npm'; cwd?:string; kind?:'test'|'build'|'check'|'visual'; script?: string; argv: string[]; valid: boolean; reason: string; fingerprint: string }
export interface TestPlan { commands: PlannedCommand[]; fingerprint: string }
export interface TaskOptions { scope?: string[]; criteria?: string[]; autoFix?: boolean }
export interface Snapshot { state: State; connection: Connection; approval: Approval | null; activeTaskId: string | null; project: Project }
export interface Bridge {
 beginDevelopment(simulated:boolean,scenario:SimulationScenario):Promise<void>; continueDevelopment():Promise<void>; pauseDevelopment():Promise<void>; stopDevelopment():Promise<void>; applyDevelopment():Promise<void>; prepareGit():Promise<void>; setMaxTasks(value:number):Promise<void>;
 snapshot(): Promise<Snapshot>; refresh(): Promise<Snapshot>; login(): Promise<void>;
 createTask(title: string, prompt: string, options?: TaskOptions): Promise<void>; startTask(id: string): Promise<void>; stopTask(id: string): Promise<void>; pauseTask(id: string): Promise<void>;
 approveOperation(): Promise<void>; applyChanges(id: string): Promise<void>; configure(settings: Partial<Pick<Settings,'mode'|'maxMinutes'|'autoFix'>>): Promise<void>; setDevelopmentMode(value:DevelopmentMode):Promise<void>; selectProject(): Promise<void>; initRepository(): Promise<void>;
 rejectApproval(): Promise<void>; saveSettings(maxAutoFixes: number): Promise<void>; runChecks(): Promise<void>;
 subscribe(cb: (snapshot: Snapshot) => void): () => void;
}
declare global { interface Window { director: Bridge } }

export interface UiConfirmation { id:string; title:string; detail:string; choices:string[] }
export interface ChatMessage { id:string; projectPath:string; role:'user'|'assistant'; text:string; at:string; error?:boolean }
export type ChatProvider='chatgpt'|'codex'|'chatgpt-plan'|'api';
export interface Settings {chatProvider?:ChatProvider;openCodeModel?:string}
export interface ChatMessage {origin?:'chatgpt'|'codex'}
export interface Bridge {setChatProvider(provider:ChatProvider):Promise<void>;saveDiscussionNote(role:'user'|'assistant',text:string,selected:boolean):Promise<string>}
export interface State { chat?:ChatMessage[] }
export interface Snapshot { confirmation?:UiConfirmation|null }
export interface Bridge { respondConfirmation(id:string,choice:number):Promise<void>; sendChat(text:string):Promise<void> }

export interface Task { directWrite?:boolean }
export interface Settings { directWrites?:boolean }
export interface State { fullAccessProjects?:string[] }

export interface Task { visualEvidence?:{comparison?:string;grayscale?:string;manifest?:string;files?:string[];detail:string}; visualError?:string; projectBrowserFailure?:boolean }

export interface Bridge { recheckDevelopment():Promise<void> }

export interface Task { countedCompletion?:boolean }

export interface ProjectProfile { name:string;kinds:string[];markers:string[];warnings:string[];visualCapture:string;subprojects?:{path:string;kinds:string[]}[] }
export interface Project { profile?:ProjectProfile }
export interface GpuStatus { preference:'high-performance';state:'pending'|'hardware'|'software'|'unavailable';enabled:boolean;adapter:string;features:Record<string,string>;updatedAt?:string;detail:string }
export interface Snapshot { gpu?:GpuStatus }

export interface ModelOption { id:string;name:string;description:string;efforts:string[];defaultEffort:string;isDefault:boolean }
export interface Settings { modelId?:string;reasoningEffort?:string;gitHubRoot?:string;autoOpenSourceTree?:boolean;browserChannel?:'chromium'|'chrome' }
export interface Snapshot { models?:ModelOption[];modelsError?:string;externalApps?:ExternalApp[] }
export interface Task { model?:string;reasoningEffort?:string;browserChannel?:'chromium'|'chrome' }
export interface GitInfo { gitDir?:string;managedPath?:string;remote?:string;upstream?:string;ahead?:number;behind?:number;sourceTreeAvailable?:boolean }
export interface ExternalApp { id:string;name:string;executable:string;args:string[] }
export interface State { externalApps?:ExternalApp[] }
export interface Bridge { reloadModels():Promise<void>;setAI(modelId:string,effort:string):Promise<void>;connectRepository():Promise<void>;commitFiles(message:string,files:string[],push:boolean):Promise<void>;pushRepository():Promise<void>;setRemote(url:string):Promise<void>;openExternalApp(id:string,url?:string):Promise<void>;addExternalApp(name:string,args:string[]):Promise<void>;setBrowser(channel:'chromium'|'chrome'):Promise<void>;openGitHubNew():Promise<void> }

export interface Snapshot { integrationMessage?:string }

export interface Snapshot { integrationBusy?:boolean }

export interface GitHubRepo { name:string;url:string;cloneUrl:string;defaultBranch:string;private:boolean }
export interface Settings { githubOwner?:string }
export interface Snapshot { githubRepos?:GitHubRepo[];githubError?:string }
export interface Bridge { reloadGitHubRepos(owner:string):Promise<void> }

export interface Bridge { linkExistingRepository():Promise<void> }

export interface GitInfo { commonDir?:string }

export interface GitInfo { sourcePath?:string;repositoryPath?:string }
export interface LocalGitBackup {project:string;git:GitInfo;backupPath?:string;remote?:string;backedUpCommit?:string}
export type LocalGitBackupAction={kind:'status'|'prepare'|'push'|'sourcetree'}|{kind:'commit';message:string;files:string[]};
export interface Bridge {localGitBackup(action:LocalGitBackupAction):Promise<LocalGitBackup>}
export interface State { repositoryBindings?:Record<string,string> }

export interface PublicationFinding { category:string;occurrences:number;files:string[] }
export interface PublicationPreview { id:string;source:string;repository:string;stage:string;head:string;files:{path:string;sourceHash:string;before?:string;after:string;redactions:number;preview:string}[];excluded:{path:string;reason:string}[];findings?:PublicationFinding[];unchanged?:number;approved:boolean;createdAt:string }
export interface Snapshot { publication?:PublicationPreview|null }
export interface Bridge { preparePublication():Promise<void>;applyPublication(files:string[]):Promise<void> }

export interface ChatMessage { development?:boolean }
export interface Workflow { ideaIds?:string[] }
export interface Bridge { selectChatIdea(id:string,selected:boolean):Promise<void>; planChatIdeas():Promise<void>;clearProjectChat():Promise<void> }

export interface AutomaticStage {id:string;title:string;goal:string;scope:string[];criteria:string[];status:'pending'|'running'|'completed'|'blocked';taskId?:string;detail?:string;plannedTaskId?:string;requirementIds?:string[];dependsOn?:string[]}
export interface IntelligentRunState {planId:string;originalGoal:string;summary:string;capacity:{source:'gateway'|'unknown';modelId?:string;contextWindow:number|null;maxOutput:number|null};warnings:string[];plan:unknown;context:unknown}
export interface RoadmapCoverageView {requirements:Array<{requirementId:string;text:string;stageIds:string[];status:'covered'|'missing'|'ambiguous'}>;stages:Array<{stageId:string;title:string;requirementIds:string[];outOfScope:boolean;reason?:string}>;missingRequirementIds:string[];ambiguousRequirementIds:string[];outOfScopeStageIds:string[];acceptable:boolean;revision?:{addedStageIds:string[];removedStageIds:string[];notes:string[]}}
export interface CompletionAuditView {items:Array<{requirementId:string;text:string;status:'verified'|'applied-unverified'|'not-started';stageId?:string;evidence:string[]}>;verifiedRequirementIds:string[];appliedUnverifiedRequirementIds:string[];notStartedRequirementIds:string[];acceptable:boolean}
export interface AutomaticRun {id:string;projectPath:string;goal:string;summary:string;phase:'planning'|'awaiting'|'running'|'paused'|'credits'|'completed'|'blocked';stages:AutomaticStage[];current:number;signatures:string[];createdAt:string;updatedAt:string;intelligent?:IntelligentRunState;coverage?:RoadmapCoverageView;completionAudit?:CompletionAuditView}

/** PAKET 7 — modelden bağımsız, yeniden açılışta korunan geliştirme hafızası. */
export type DevelopmentFlowStep='goal'|'analysis'|'requirements'|'roadmap'|'roadmap-audit'|'task-split'|'model-quota'|'development'|'verification'|'repair'|'stage-acceptance'|'next-stage'|'goal-audit';
export type DevelopmentFlowStatus='pending'|'active'|'completed'|'blocked';
export interface DevelopmentFlowRecord {step:DevelopmentFlowStep;status:DevelopmentFlowStatus;detail?:string;at?:string}
export interface DevelopmentMemoryStage {stageId:string;title:string;status:AutomaticStage['status'];requirementIds:string[];evidence:string[];decision?:string;updatedAt:string}
export interface DevelopmentMemory {
  runId:string;projectPath:string;project:string;
  requirements:{count:number;ids:string[];fingerprint:string};
  completed:string[];inProgress:string[];pending:string[];
  currentPackage:number;
  lastVerified:string[];
  blockers:string[];
  next:string[];
  decisions:string[];
  flow:DevelopmentFlowRecord[];
  stages:DevelopmentMemoryStage[];
  updatedAt:string;
}
export function formatDevelopmentMemory(memory:DevelopmentMemory):string {
  const lines=(values:string[])=>values.length?values.map(value=>'- '+value.replace(/\s+/g,' ').trim()).join('\n'):'- (yok)';
  return [
   'PROJECT: '+memory.project,
   'REQUIREMENTS: '+memory.requirements.count+' ('+memory.requirements.ids.join(', ')+')',
   'COMPLETED: '+memory.completed.length+(memory.completed.length?' ('+memory.completed.join(', ')+')':''),
   'IN_PROGRESS: '+memory.inProgress.length+(memory.inProgress.length?' ('+memory.inProgress.join(', ')+')':''),
   'PENDING: '+memory.pending.length+(memory.pending.length?' ('+memory.pending.join(', ')+')':''),
   'CURRENT PACKAGE: '+memory.currentPackage,
   'LAST VERIFIED:\n'+lines(memory.lastVerified),
   'BLOCKERS:\n'+lines(memory.blockers),
   'NEXT:\n'+lines(memory.next),
   'FLOW: '+memory.flow.map(item=>item.step+':'+item.status).join(' | ')
  ].join('\n');
}
export interface State {automatic?:AutomaticRun;orchestration?:DevelopmentMemory}
export interface Bridge {openCodeModels():Promise<string[]>;setOpenCodeModel(model:string):Promise<void>;subscribeVisualTarget(cb:(target:{projectPath:string;location:string;selector:string;label:string})=>void):()=>void}
export interface Bridge {prepareAutomatic(goal:string,strategy?:'auto'|'focused'|'roadmap'|'intelligent',attachmentIds?:string[]):Promise<void>;startAutomatic():Promise<void>;pauseAutomatic():Promise<void>}
export interface Bridge {retryDevelopmentQuota(model:string):Promise<void>}

export interface Bridge {taskChanges(id:string):Promise<Change[]>;taskLogs(id:string,offset:number):Promise<{total:number;logs:Log[]}>}

export interface Bridge {verifyBlockedAutomatic():Promise<void>}

export interface ProjectMemory {analysisFiles?:Record<string,string>;analysisSummary?:string;analysisAt?:string;discussionBatches?:Record<string,string>;discussionFiles?:Record<string,string>;discussionSummary?:string;discussionAnalyses?:Partial<Record<ChatSendMode,{key:string;text:string;refs:ChatReference[]}>>}
export interface DevelopmentAttachment {id:string;name:string;path:string;image:boolean}
export interface Task {attachments?:DevelopmentAttachment[]}
export interface Bridge {pickDevelopmentAttachments():Promise<DevelopmentAttachment[]>}
export interface AutomaticRun {attachments?:DevelopmentAttachment[];sourceDigest?:string;requestKey?:string}
export interface Task {modelCalls?:number}

export interface ProjectMemory {localChanges?:{added:number;modified:number;deleted:number;checkedAt:string}}

export interface Bridge {repairBlockedAutomatic():Promise<void>}

export interface Bridge {taskDetail(id:string):Promise<Task>}

export interface LaunchService {id:string;name:string;cwd:string;argv:string[];kind:'web'|'desktop'|'terminal';url?:string;healthUrl?:string;env?:Record<string,string>;port?:number;debug?:'node'|'python';debugArgv?:string[];urlFromOutput?:boolean;shutdownFile?:string;startupTimeoutMs?:number}
export interface LaunchProfile {id:string;name:string;kind:'web'|'desktop'|'terminal';description:string;services:LaunchService[];source:'detected'|'configured'|'custom'}
export interface RuntimeIncident {id:string;kind:'port'|'startup'|'exit'|'http'|'shutdown'|'browser';service:string;code?:string|number;detail:string;action?:string;firstAt:string;lastAt:string;count:number;status:'unresolved'|'verified'}
export interface RunServiceState {id:string;name:string;pid?:number;status:'starting'|'running'|'exited'|'failed';command:string;cwd:string;url?:string;healthUrl?:string;httpStatus?:number;previewStatus?:number;previewReady?:boolean;startedAt?:string;identity?:{birth:string;executable:string};observedUrl?:string;ready:boolean;exitCode?:number|null;debugPort?:number;detail:string}
export interface RunLog {at:string;service:string;kind:'stdout'|'stderr'|'system'|'browser';text:string}
export interface ProjectRunState {id?:string;projectPath:string;profileId?:string;profileName?:string;kind?:'web'|'desktop'|'terminal';status:'idle'|'starting'|'running'|'stopping'|'stopped'|'failed';debug:boolean;startedAt?:string;endedAt?:string;url?:string;previewReady?:boolean;incidents?:RuntimeIncident[];processes?:{pid:number;parentPid:number;name:string;service:string;ports:number[]}[];services:RunServiceState[];logs:RunLog[];logFile?:string;message:string}
export interface CustomLaunch {name:string;command:string;kind:'web'|'desktop'|'terminal';url?:string;cwd?:string}
export interface Bridge {launchProfiles():Promise<LaunchProfile[]>;saveLaunchProfile(profile:CustomLaunch):Promise<LaunchProfile[]>;deleteLaunchProfile(id:string):Promise<LaunchProfile[]>;runSnapshot():Promise<ProjectRunState>;startProject(profileId:string,debug:boolean,open:boolean):Promise<void>;stopProject():Promise<void>;restartProject():Promise<void>;openProjectRun(target:'browser'|'preview'|'devtools'|'editor'|'node-inspector'):Promise<void>;subscribeRun(cb:(state:ProjectRunState)=>void):()=>void}

export interface Bridge {pickRunExecutable():Promise<string|null>}

export interface Bridge {queueRunErrors():Promise<string>}

export interface Task {focused?:boolean}
export interface DirectChangeTargetView {path:string;line:number;snippet:string;reason:string;score:number}
export interface DirectChangeView {intent:'direct-edit'|'bounded-change';text:string;operation:string;targets:DirectChangeTargetView[];files:string[];resolved:boolean;ambiguous:boolean;notes:string[];analyzedBy:'local'|'batch'}
export interface AutomaticBatchView {id:string;state:string;items:number;completed:number;reused:boolean;notes:string[]}
export interface AutomaticRun {execution?:'focused'|'roadmap';agent?:boolean;approvedThrough?:number;webDelivery?:boolean;designPreview?:string;deliveryVerified?:boolean;directive?:DirectChangeView;batch?:AutomaticBatchView}

export interface ModelRouteView {kind:string;source:'gateway-catalog'|'gateway-profile'|'unknown';selectedModelId:string|null;acceptable:boolean;warnings:string[]}
export interface ModelFailureView {kind:string;evidence:string;handledBy:'switch'|'wait'|'repair'|'block';retryAt:number|null}
export interface TaskRoutingView {route:ModelRouteView;failure?:ModelFailureView;action?:'switch'|'wait'|'repair'|'block';alternativeModelId?:string}
export interface Task {routing?:TaskRoutingView}
export interface AutomaticStage {routing?:TaskRoutingView}

export type DevelopmentJobStatus='Queued'|'Waiting for Quota'|'Processing'|'Completed'|'Failed'|'Retry Pending'|'Cancelled';
export interface DevelopmentQuotaReservation {rpm:number|null;tpm:number|null;rpd:number|null;tpd:number|null;concurrent:number|null;inputTokens:number;outputTokens:number;source:'gateway'|'unknown';atomic:boolean;gatewayRequestId?:string;acquiredAt:string;releasedAt?:string}
export interface DevelopmentJob {id:string;projectPath:string;goal:string;kind:string;priority:number;modelId:string|null;status:DevelopmentJobStatus;createdAt:string;updatedAt:string;availableAt:number;attempts:number;maxAttempts:number;inputTokens:number;outputTokens:number;taskId?:string;error?:string;failureKind?:string;waitReason?:string;reservation?:DevelopmentQuotaReservation;finishedAt?:string}
export interface SchedulerState {jobs:DevelopmentJob[];updatedAt:string}
export interface State{scheduler?:SchedulerState}

export interface ImprovementOpportunity {id:string;project:string;at:string;kind:'profile';status:'detected'|'queued'|'available'|'verified';attemptedVersion?:string;detail:string}
export interface Settings {selfImprovementEnabled?:boolean}
export interface Bridge {setSelfImprovement(enabled:boolean):Promise<void>}

export interface HealingProgress {id:string;capabilityKey?:string;phase:'analyzing'|'validating'|'activating'|'completed'|'failed'|'cancelled'|'waiting-credits'|'unknown';summary:string;startedAt:string;updatedAt:string;stage?:string;events:{at:string;text:string}[];checks:{name:string;status:'running'|'passed'|'failed'|'unknown';detail?:string}[];files:string[];logs:string[];legacy?:boolean}

/** Doğrulanmış onarımın gerçek kaynak ağacına onaylı aktarımı. */
export interface HealingSourceChange {path:string;kind:'modified'|'added'|'deleted';beforeHash?:string;afterHash?:string}
export interface PromotionCheck {name:string;ok:boolean;detail:string}
export type PromotionMode='director'|'project';
export interface PromotionHistoryEntry {at:string;version:string;target:string;mode:PromotionMode;files:string[];ok:boolean;restored:boolean}
export interface HealingSourceView {version?:string;stage?:string;base?:string;changes:HealingSourceChange[];target?:string;mode:PromotionMode;valid:boolean;reason?:string;history:PromotionHistoryEntry[]}
export interface PromotionResult {ok:boolean;version:string;target:string;mode:PromotionMode;applied:string[];skipped:string[];restored:boolean;checks:PromotionCheck[]}
export interface Settings {healingSourceRoot?:string}
export interface Bridge {
 chooseHealingSourceRoot():Promise<string|undefined>;
 setHealingSourceRoot(root:string):Promise<void>;
 healingSourceView(target:string|undefined,mode:PromotionMode):Promise<HealingSourceView>;
 promoteHealingSource(target:string,mode:PromotionMode):Promise<PromotionResult>;
}

/* ---- v0.5: ChatGPT Plan entegrasyonu ---------------------------------- */
/** Sohbet kaydının gerçek kaynağı. `origin` alanı eski kayıtlarla uyumluluk için korunur. */
export type ChatSource='api'|'manual-chatgpt'|'codex'|'chatgpt-plan';
export type ChatMessageStatus='streaming'|'completed'|'interrupted'|'failed';
export interface ChatReference{path:string;line?:number}
export interface ChatMessage{source?:ChatSource;status?:ChatMessageStatus;refs?:ChatReference[];model?:string}
/** Proje başına ChatGPT Plan konuşma oturumu (token içermez). */
export interface ChatSessionRecord{threadId:string;model?:string;updatedAt:string}
export interface State{chatSessions?:Record<string,ChatSessionRecord>}

export type ChatGptConnectionState='unavailable'|'signed-out'|'authorizing'|'connected'|'expired'|'error';
export interface ChatGptAccount{key:string;label:string;email?:string;active:boolean;planEnabled:boolean;signedOut?:boolean}
export interface ChatGptModel{id:string;name:string}
/** Renderer'a giden durum. Hiçbir token, refresh token veya id token içermez. */
export interface ChatGptStatus{state:ChatGptConnectionState;connected:boolean;planEnabled:boolean;message:string;account?:{key:string;label:string;email?:string};accounts:ChatGptAccount[];models:ChatGptModel[];selectedModel?:string;expiresAt?:number;code?:string}
export interface Snapshot{chatgpt?:ChatGptStatus;analysisApi?:import('./analysis-providers.js').AnalysisProfileView&{provider:import('./analysis-providers.js').AnalysisProviderId};analysisProfiles?:Partial<Record<import('./analysis-providers.js').AnalysisProviderId,import('./analysis-providers.js').AnalysisProfileView>>}
export interface Bridge {
 setAnalysisApi(config:{provider?:import('./analysis-providers.js').AnalysisProviderId;endpoint:string;model:string;key:string;clearKey?:boolean}):Promise<void>;
 listAnalysisModels(config:{provider:import('./analysis-providers.js').AnalysisProviderId;endpoint:string;key:string}):Promise<string[]>;
}

export type ChatSendMode='chat'|'analysis'|'architecture'|'issues'|'plan';
export interface ChatDeltaEvent{type:'delta'|'end'|'status';messageId:string;projectPath:string;delta?:string;progress?:string;status?:ChatMessageStatus;error?:string;refs?:ChatReference[]}
export interface Bridge{
 signInChatGpt(accountKey?:string):Promise<ChatGptStatus>;
 signOutChatGpt(accountKey?:string):Promise<ChatGptStatus>;
 switchChatGptAccount(key:string):Promise<ChatGptStatus>;
 chatGptStatus():Promise<ChatGptStatus>;
 reloadChatGptModels():Promise<ChatGptStatus>;
 setChatGptModel(id:string):Promise<ChatGptStatus>;
 stopChat():Promise<void>;
 sendChat(text:string,mode?:ChatSendMode,shareSource?:boolean):Promise<void>;
 subscribeChat(cb:(event:ChatDeltaEvent)=>void):()=>void;
}

/* ---- v0.5: OpenCode oturumları ve sağlayıcı anahtarları ----------------- */
/** Bir projenin sürdürülen OpenCode sohbeti. Kimlik bilgisi veya anahtar içermez. */
export interface OpenCodeSessionRecord {
 id:string;
 projectPath:string;
 model?:string;
 title?:string;
 createdAt:string;
 updatedAt:string;
 turns:number;
}
export interface State{openCodeSessions?:Record<string,OpenCodeSessionRecord>}
export interface OpenCodeSessionSummary{id:string;title?:string;created:number;updated:number}
export interface OpenCodeSessionView{active?:OpenCodeSessionRecord;sessions:OpenCodeSessionSummary[]}
/** Proje oturumlarını ve Director hafızasını sıfırlama sonucu. */
export interface ProjectResetView{
 removedTasks:number;removedRuns:number;removedEvidence:number;removedAttachments:number;
 memoryCleared:boolean;chatCleared:number;sessionCleared:boolean;schedulerCleared:number;
 openCodeSessionsFound:number;openCodeSessionsDeleted:number;openCodeSessionFailures:number;
 warning?:string;
}
export interface OpenCodeProviderMethod{type:string;names?:string[];id?:string}
export interface OpenCodeProviderConnection{id:string;label:string;method:string;origin?:'echo-manipulator'}
export interface OpenCodeProviderView{id:string;name:string;methods:OpenCodeProviderMethod[];connections:OpenCodeProviderConnection[]}
export interface OpenCodeProviderRemovalView{removed:number;failed:number;providers:string[];cancelled?:boolean}
export interface Bridge{
 openCodeSession():Promise<OpenCodeSessionView>;
 newOpenCodeSession():Promise<void>;
 resetProjectMemory():Promise<ProjectResetView|undefined>;
 openCodeProviders():Promise<OpenCodeProviderView[]>;
 connectOpenCodeProvider(provider:string,key:string,label?:string):Promise<void>;
 disconnectOpenCodeProvider(provider:string,credential:string):Promise<void>;
 removeEchoManipulatorProviders():Promise<OpenCodeProviderRemovalView>;
 removeAllOpenCodeProviders():Promise<OpenCodeProviderRemovalView>;
}

/* ---- v0.7 Paket 1: Echo Manipulator Gateway ---------------------------- */
export type GatewayStatus='disabled'|'disconnected'|'connecting'|'connected'|'error';
export interface GatewayCapabilityView {
  contextWindow:number|null;
  maxOutput:number|null;
  toolCalling:boolean|null;
  vision:boolean|null;
  reasoning:boolean|null;
  streaming:boolean|null;
  batch:boolean|null;
  coding:null;
  longText:null;
  jsonReliability:'unverified';
}
export interface GatewayQuotaView {
  rpm:number|null;
  tpm:number|null;
  rpd:number|null;
  tpd:number|null;
  concurrent:number|null;
  rpmRemaining?:number|null;
  tpmRemaining?:number|null;
  rpdRemaining?:number|null;
  tpdRemaining?:number|null;
  concurrentInUse?:number|null;
  reservationId?:string|null;
  inputTokens:number|null;
  outputTokens:number|null;
  contextWindow:number|null;
  inputReservation:number|null;
  outputReservation:number|null;
  quotaWaitMs:number|null;
  observedAt?:string;
  source:'model-capabilities'|'opencode-profile'|'unknown';
  reservationSource:'gateway-headers'|'unknown';
}
export interface GatewayProfileView {
  modelId:string;
  accountId:string;
  target:string;
  compatibility:string|null;
  context:number;
  output:number;
}
export interface GatewayOpenCodeRemovalView {
  removed:string[];
  files:Array<{file:string;removed:string[];remaining:string[]}>;
}
export interface GatewayModelView {
  id:string;
  name:string;
  provider:string;
  upstream:string;
  protocol:string|null;
  compatibility:string|null;
  inferenceApproved:boolean;
  capabilities:GatewayCapabilityView;
  quota:GatewayQuotaView;
}
export interface GatewayIncident {
  code:string;
  status:number;
  message:string;
  retryAt:number|null;
  constraints:unknown[];
  requestId:string;
  gatewayRequestId?:string;
  at:string;
}
export interface GatewayView {
  enabled:boolean;
  status:GatewayStatus;
  baseUrl?:string;
  client?:string;
  accountId?:string;
  modelId?:string;
  models:GatewayModelView[];
  checkedAt?:string;
  requestId?:string;
  gatewayRequestId?:string;
  error?:string;
  lastIncident?:GatewayIncident;
  quotaNote:string;
}
export interface GatewayConfigInput {enabled:boolean;baseUrl:string;token:string;accountId?:string;modelId?:string}
export interface Snapshot {gateway?:GatewayView}
export interface Bridge {
  gatewayConfigure(config:GatewayConfigInput):Promise<GatewayView>;
  gatewayRefresh():Promise<GatewayView>;
  gatewayModels():Promise<GatewayModelView[]>;
  gatewayProfile(modelId:string):Promise<GatewayProfileView>;
  gatewayRemoveOpenCodeProviders():Promise<GatewayOpenCodeRemovalView>;
}

/* ---- v0.7 Paket 8: Gerçek uygulama testi ve Git yayın kapısı ----------- */
export type ReleaseStepId='typecheck'|'unit'|'integration'|'build'|'electron'|'user-flow'|'visual'|'git-review';
export type ReleaseGateStatus='idle'|'running'|'verified'|'committed'|'pushed'|'failed';
export interface ReleaseStepView {id:ReleaseStepId;label:string;command?:string;ok:boolean;detail:string;durationMs:number;at:string}
export interface ReleaseVerificationView {
  packageId:string;package:string;root:string;head:string;branch?:string;remote?:string;
  sourceDigest:string;candidates:string[];excluded:{path:string;reason:string}[];
  steps:ReleaseStepView[];token:string;reviewedAt:string;reportPath?:string;
}
export interface ReleaseGateView {
  status:ReleaseGateStatus;updatedAt:string;progress?:ReleaseStepId;
  verification?:ReleaseVerificationView;
  commit?:{message:string;files:string[];hash:string;branch?:string;token:string;at:string};
  push?:{branch:string;remote:string;at:string;token:string};
  error?:string;
}
export interface ReleaseVerifyInput {packageId:string;package:string}
export interface ReleaseCommitInput {message:string;files:string[]}
export interface Snapshot {releaseGate?:ReleaseGateView|null}

/* ---- v0.7 Paket 10: uçtan uca doğrulama görünümü ----------------------- */
export interface E2EScenarioView {id:string;label:string;ok:boolean;detail:string;durationMs:number;evidenceSource:string}
export interface E2EQualityMetricsView {
  providerModelCalls:number;unnecessaryModelCalls:number;
  failedProviderModelCalls:number;failedModelCallRatio:number;
  estimatedTokens:number;averageScenarioDurationMs:number;lostRequirements:number;
  requirementCoverageRatio:number;repairSuccessRatio:number;realAppTestRatio:number;gitPublishOk:boolean;
}
export interface E2EFlowStepView {id:number;label:string;ok:boolean;detail:string;source:string}
export interface E2EVerificationView {
  generatedAt:string;version:string;scenarios:E2EScenarioView[];flow?:E2EFlowStepView[];
  metrics:E2EQualityMetricsView;acceptable:boolean;notes:string[];
}
export interface Snapshot {e2e?:E2EVerificationView}
export interface Bridge {
  releaseGateStatus():Promise<ReleaseGateView>;
  verifyRelease(input:ReleaseVerifyInput):Promise<ReleaseGateView>;
  commitRelease(input:ReleaseCommitInput):Promise<ReleaseGateView>;
  pushRelease():Promise<ReleaseGateView>;
}