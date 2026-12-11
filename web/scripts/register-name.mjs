/** Registers a DPNS username for <role>'s identity: node scripts/register-name.mjs <role> <label> */
import { connect, describeError, readState, signerFor, writeState } from './lib.mjs';

const [role, label] = process.argv.slice(2);
if (!role || !label) {
  console.error('usage: register-name.mjs <role> <label>');
  process.exit(2);
}
try {
  const state = readState(role);
  if (!state?.identityId) throw new Error(`no registered identity for role ${role}`);
  const sdk = await connect();
  const existing = await sdk.dpns.username(state.identityId).catch(() => undefined);
  if (existing) {
    console.log(JSON.stringify({ role, name: existing, existing: true }));
    process.exit(0);
  }
  if (!(await sdk.dpns.isNameAvailable(label))) throw new Error(`the name ${label} is taken`);
  if (await sdk.dpns.isContestedUsername(label)) throw new Error(`the name ${label} would be contested; pick one of 20+ characters or with a digit 2-9`);
  const { identity, identityKey, signer } = await signerFor(sdk, state, 1);
  await sdk.dpns.registerName({ label, identity, identityKey, signer });
  state.name = label;
  writeState(role, state);
  console.log(JSON.stringify({ role, name: label }));
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
