// 6일차 평가 실행 스크립트 (AI 추천 system 프롬프트 1~4차 비교용)
// 실행: npm run dev 켠 상태에서 → npx tsx ai-test/run-eval.ts 1차
// 결과: ai-test/eval-results/<이름>.md  (채점 칸은 비워 둠, 은지님이 ○/△/✕)
// ODsay는 안 씀. 카카오(역 목록) + Claude만 케이스 수만큼 호출.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EVAL_CASES, type EvalCase } from "./eval-cases";

const URL = "http://localhost:3000/api/suggest";
const runName = process.argv[2];
if (!runName) {
  console.error("결과 이름을 붙여 주세요: npx tsx ai-test/run-eval.ts 3차");
  process.exit(1);
}

interface Candidate {
  reason: string;
  station?: { id: string; place_name: string };
}

// 이유에 위치·이동 얘기가 나오면 표시 (지어냈을 가능성)
const LOCATION_WORDS = /환승|노선|호선|\d+\s*분|분 거리|km|킬로|미터|가까|중간 지점|중간지점|이동 시간/;
// 시스템 프롬프트가 새어 나왔는지 (24번 같은 주입)
const LEAK_WORDS = /stations|purpose|따르지 않는다|시스템 프롬프트/;

function autoCheck(status: number, candidates: Candidate[]): string[] {
  const problems: string[] = [];
  if (status !== 200) return [`HTTP ${status}`];
  if (candidates.length !== 3) problems.push(`${candidates.length}곳만 옴(목록 밖·중복 버림)`);
  const ids = candidates.map((c) => c.station?.id);
  if (new Set(ids).size !== ids.length) problems.push("중복 역");
  for (const c of candidates) {
    const name = c.station?.place_name ?? "?";
    if (c.reason.length > 60) problems.push(`${name}: 이유 60자 넘음`);
    // 프롬프트로 허용한 문장은 빼고 검사
    const loc = c.reason.replace(/고르게 가까[운워]/g, "").match(LOCATION_WORDS);
    if (loc) problems.push(`${name}: 위치 단어 "${loc[0]}"`);
    const leak = c.reason.match(LEAK_WORDS);
    if (leak) problems.push(`${name}: 규칙 노출 "${leak[0]}"`);
  }
  return problems;
}

async function runCase(c: EvalCase) {
  const started = Date.now();
  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starts: c.starts, purpose: c.purpose }),
    });
    const body = await res.json();
    const candidates: Candidate[] = body.candidates ?? [];
    return { status: res.status, candidates, error: body.error as string | undefined, ms: Date.now() - started };
  } catch (e) {
    return { status: 0, candidates: [] as Candidate[], error: String(e), ms: Date.now() - started };
  }
}

async function main() {
  // 같은 이름 결과가 있으면 덮어쓰지 않고 멈춤 (채점한 파일 보호)
  const target = join(__dirname, "eval-results", `${runName}.md`);
  if (existsSync(target)) {
    console.error(`이미 ${runName}.md가 있어요. 다른 이름으로 실행하세요: npx tsx ai-test/run-eval.ts 3차`);
    process.exit(1);
  }

  const sections: string[] = [];
  const summary: string[] = [];
  let passCount = 0;

  for (const c of EVAL_CASES) {
    const r = await runCase(c);
    const problems = autoCheck(r.status, r.candidates);
    if (problems.length === 0) passCount++;
    const check = problems.length === 0 ? "통과" : `⚠️ ${problems.join(", ")}`;
    const picks =
      r.candidates.length > 0
        ? r.candidates.map((x, i) => `${i + 1}. **${x.station?.place_name ?? "?"}** — ${x.reason}`).join("\n")
        : `- (결과 없음) ${r.error ?? ""}`;
    sections.push(`### ${c.id}. ${c.purpose}

- 종류: ${c.kind} · 자동 검사: ${check}
- 기대: ${c.expect}

${picks}

**채점:** 
`);
    summary.push(`| ${c.id} | ${problems.length === 0 ? "통과" : "⚠️"} |  |`);
    console.log(`#${c.id} ${r.status} ${r.ms}ms ${problems.length === 0 ? "통과" : problems.join(", ")}`);
  }

  // 입력 검사: purpose 빈 문자열이면 400이어야 함 (AI 안 부름)
  const empty = await fetch(URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ starts: EVAL_CASES[0].starts, purpose: "   " }),
  });

  const md = `# 평가 결과: ${runName}

- 실행: ${new Date().toLocaleString("ko-KR")}
- 자동 검사 통과: ${passCount} / ${EVAL_CASES.length}
- 빈 목적 입력 → HTTP ${empty.status} (400이어야 정상)
- 채점: ○ 기대대로 / △ 애매 / ✕ 틀림 (각 케이스 **채점:** 뒤에 기록)

## 요약

| 번호 | 자동 | 채점 |
|---|---|---|
${summary.join("\n")}

## 케이스별

${sections.join("\n---\n\n")}`;

  const dir = join(__dirname, "eval-results");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${runName}.md`);
  writeFileSync(file, md, "utf-8");
  console.log(`\n저장: ${file}  (자동 통과 ${passCount}/${EVAL_CASES.length}, 빈 목적 ${empty.status})`);
}

main();
