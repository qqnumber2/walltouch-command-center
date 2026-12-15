export function hasRepairFlag(argv: readonly string[]): boolean {
  return argv.includes("--walltouch-repair") || argv.includes("--updated");
}

export function buildShellQuery(safeMode: boolean, repairMode: boolean): string {
  const query = new URLSearchParams();
  if (safeMode) query.set("safe", "1");
  if (repairMode) query.set("repair", "1");
  const value = query.toString();
  return value ? `?${value}` : "";
}

export interface ShellLaunchPolicy {
  acceptSecondInstance(argv: readonly string[]): boolean;
  query(safeMode: boolean): string;
}

export function createShellLaunchPolicy(initialArgv: readonly string[]): ShellLaunchPolicy {
  let repairModeRequested = hasRepairFlag(initialArgv);
  return {
    acceptSecondInstance(argv) {
      const requested = hasRepairFlag(argv);
      if (requested) repairModeRequested = true;
      return requested;
    },
    query: (safeMode) => buildShellQuery(safeMode, repairModeRequested)
  };
}

