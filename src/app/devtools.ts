// The development tools switch (REQ-081, DES-042): snapshots (REQ-078) and play-test notes (REQ-080).
// On unless VITE_DEV_TOOLS=0 (`./run.sh --no-dev-tools`). To make the tools opt-in, change this to
// `=== '1'` and the DEV_TOOLS default in run.sh to 0.
export const DEV_TOOLS = import.meta.env.VITE_DEV_TOOLS !== '0';
