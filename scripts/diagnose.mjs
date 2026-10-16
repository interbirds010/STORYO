import { diagnoseEngine } from "../server/core/engine.mjs";
try {
  console.log(JSON.stringify(await diagnoseEngine(), null, 2));
} catch {
  console.error(
    "STORYO Codex 진단 실패: 데스크톱 실행 파일과 ChatGPT 로그인을 확인하세요.",
  );
  process.exitCode = 1;
}
