'use strict';

function isNextDeviceSequence(lastAccepted, received) {
  const last = Number(lastAccepted);
  return Number.isSafeInteger(last) && Number.isSafeInteger(received) && received === last + 1;
}

module.exports = { isNextDeviceSequence };
