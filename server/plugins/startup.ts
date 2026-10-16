import { initializeJobs } from "../core/jobs.mjs";
export default defineNitroPlugin(async () => {
  try {
    await initializeJobs();
  } catch {
    console.warn(
      "STORYO DB 연결을 확인하세요. npm run db:migrate 실행 여부를 점검하세요.",
    );
  }
});
