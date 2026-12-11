/** Deletes a document <role> owns: node scripts/delete-document.mjs <role> <type> <documentId> */
import { connect, describeError, readState, signerFor } from './lib.mjs';

const [role, type, id] = process.argv.slice(2);
try {
  const state = readState(role);
  const contract = readState('contract');
  const sdk = await connect();
  const { identityKey, signer } = await signerFor(sdk, state, 2);
  await sdk.documents.delete({ document: { id, ownerId: state.identityId, dataContractId: contract.contractId, documentTypeName: type }, identityKey, signer });
  console.log(JSON.stringify({ deleted: id }));
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
