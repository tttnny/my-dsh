import { parsePrNumber } from "./types.ts";
import type {
  CiClean,
  GitHubMergeAllowed,
  PrContext,
  ReadyPr,
  TerminalVerdict,
} from "./types.ts";

type ReadyVerdict = Extract<TerminalVerdict, { readonly kind: "READY" }>;

const context = {
  owner: "octocat",
  repo: "hello-world",
  number: parsePrNumber(123),
} satisfies PrContext;
const cleanCi = {
  kind: "ci-clean",
  source: "gh-pr-checks",
  all: [
    {
      kind: "passed",
      name: "ci",
      reportedState: "SUCCESS",
      description: "",
      link: "",
      workflow: "",
    },
  ],
  failed: [],
  pending: [],
  hadPreviousPassingCi: false,
  github: {
    kind: "allowed",
    basis: "merge-state",
    mergeStateStatus: "CLEAN",
    headRollupState: "SUCCESS",
  },
} satisfies CiClean;
const readyPr = {
  kind: "ready-pr",
  context,
  proof: {
    mergeability: "clear",
    threads: [],
    ci: cleanCi,
    gate: {
      state: "OPEN",
      reviewDecision: "APPROVED",
      draft: "not-draft",
    },
  },
} satisfies ReadyPr;
const ready = {
  schemaVersion: 1,
  sequence: 1,
  observedAt: "2026-07-26T00:00:00.000Z",
  mode: "single",
  kind: "READY",
  terminal: true,
  exitCode: 0,
  scope: { kind: "single", pr: readyPr },
} satisfies ReadyVerdict;

const refused = {
  kind: "allowed",
  basis: "rollup",
  mergeStateStatus: "BLOCKED",
  headRollupState: "FAILURE",
} as const;

const refusalIsNotClean = { ...cleanCi, github: refused } as const;
const readyWithBlockerExit = { ...ready, exitCode: 4 } as const;

const unprovenPr = { kind: "ready-pr", context } as const;

type Assignable<From, To> = [From] extends [To] ? true : false;
type Assert<T extends true> = T;
type AssertNotAssignable<From, To> = Assert<Assignable<From, To> extends false ? true : false>;

type _refusedIsNotAllowed = AssertNotAssignable<typeof refused, GitHubMergeAllowed>;
type _refusalIsNotClean = AssertNotAssignable<typeof refusalIsNotClean, CiClean>;
type _readyWithBlockerExit = AssertNotAssignable<typeof readyWithBlockerExit, ReadyVerdict>;
type _readyWithoutProof = AssertNotAssignable<typeof unprovenPr, ReadyPr>;
