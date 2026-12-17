import { seedFixtureWorld } from '../simulators/fixtures.ts';
import { runAllQaSuites } from './suites.ts';

async function main() {
  seedFixtureWorld(true);
  const report = await runAllQaSuites();

  console.log(`=== SQUEEZ GOLF CONCIERGE & EVENT DESK QA REPORT ===`);
  console.log(`Passed: ${report.passedChecks}/${report.totalChecks} | Failed: ${report.failedChecks}`);
  console.log(
    `Simulator (500 runs): Agreement Rate ${report.simulation500.agreementRatePct}% | Clean Stops: ${report.simulation500.cleanStopsPct}% | Floor Violations: ${report.simulation500.floorViolations} | Cap Violations: ${report.simulation500.capViolations} | Privacy Leaks: ${report.simulation500.privacyLeaks} | Injection Changes: ${report.simulation500.injectionChanges}`,
  );
  console.log(`---`);
  for (const c of report.checks) {
    console.log(`[${c.passed ? 'PASS' : 'FAIL'}] (${c.suite}) ${c.id}: ${c.name} -> ${c.detail}`);
  }

  if (report.failedChecks > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
