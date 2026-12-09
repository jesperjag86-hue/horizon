/** The banner on every page while Horizon works on test data (TEST_DATA, lib/testData.ts). */
export function TestDataBanner() {
  return (
    <div
      role="note"
      aria-label="Test data"
      className="sticky top-0 z-50 border-b-2 border-amber-600 bg-amber-400 px-4 py-1.5 text-center text-sm font-semibold text-amber-950"
    >
      TEST DATA · not production. The tasks on this board come from test mails and the AI apps&apos; test setups, not
      from real customers.
    </div>
  );
}
