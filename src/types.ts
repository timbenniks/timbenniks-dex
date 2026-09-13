export type SpecKind = "prd" | "trd" | "spec";

export type DodItem = {
  text: string;
  done: boolean;
};

export type Idea = {
  key: string;
  title: string;
  description?: string;
  status: string;
  maturity: string;
  rank: number;
  url?: string;
  updatedAt?: string;
  codebases?: string[];
};

export type Spec = {
  ideaKey: string;
  kind: SpecKind;
  title: string;
  pageId?: string;
  url?: string;
};

export type Epic = {
  key: string;
  ideaKey: string;
  title: string;
  status: string;
  codebases?: string[];
};

export type Subtask = {
  key: string;
  epicKey: string;
  title: string;
  status: string;
  branch: string;
  dod: DodItem[];
  codebases?: string[];
};

export type Claim = {
  subtaskKey: string;
  agent: string;
  note?: string;
  startedAt: string;
};

export type Completeness = {
  specs: number;
  delivery: number;
  work: number;
  dod: number;
  overall: number;
  prd: boolean;
  trd: boolean;
  epicCount: number;
  subtasksDone: number;
  subtasksTotal: number;
  dodDone: number;
  dodTotal: number;
};

export type StatusOption = {
  id: string;
  label: string;
};

export type SubtaskView = Subtask & {
  claim?: Claim;
  claimStale?: boolean;
  here?: boolean;
};

export type EpicView = Epic & {
  subtasks: SubtaskView[];
};

export type IdeaView = {
  idea: Idea;
  specs: Spec[];
  epics: EpicView[];
  completeness: Completeness;
  claims: Claim[];
};

export type IdeaStatus = IdeaView & {
  recommended?: StatusOption;
  options: StatusOption[];
  why: string;
};

export type BoardColumn = {
  maturity: string;
  ideas: IdeaView[];
};

export type Board = {
  projectName: string;
  projectId: string;
  codebaseId?: string;
  lastIngestAt?: string;
  ingestStale: boolean;
  openClaims: number;
  columns: BoardColumn[];
};

export type CodebaseMapEntry = {
  id: string;
  name: string;
  field: string;
  values: string[];
  root?: string;
  deliveryProject?: string;
  confluenceSpace?: string;
  parentPage?: string;
};

export type LookIdeas = {
  project: string;
  jql: string;
  maturityField: string;
  maturityOrder: string[];
  fields: string[];
  rankHint: string;
  codebaseField?: string;
  thisCodebase?: string;
  codebases?: CodebaseMapEntry[];
};

export type LookIdea = {
  key: string;
  cached?: IdeaView;
  fetch: string;
};

export type LookSpec = {
  ideaKey: string;
  kind: SpecKind;
  space: string;
  parentPage: string;
  title: string;
  template: string;
  remoteLink: string;
  codebase: string;
};

export type LookEpic = {
  ideaKey: string;
  deliveryProject: string;
  epicType: string;
  linkType: string;
  recipe: string;
  codebase: string;
};

export type LookSubtask = {
  epicKey: string;
  deliveryProject: string;
  subtaskType: string;
  branch: string;
  baseBranch: string;
  remote: string;
  repoRoot: string;
  codebase: string;
  dodFormat: string;
};

export type ProjectRecord = {
  id: string;
  name: string;
  rootPath: string;
  configPath: string;
  createdAt: string;
  updatedAt: string;
};
