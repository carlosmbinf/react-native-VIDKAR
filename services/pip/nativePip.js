export const isNativePipAvailable = () => false;

export const addNativePipListener = () => () => {};

export const closeNativePip = async () => false;

export const startNativeCallService = async () => false;
export const stopNativeCallService = async () => false;

export const setNativePipPlayerActive = async () => ({
  supported: false,
  playerActive: false,
  inPictureInPicture: false,
});

export const getNativePipStatus = async () => ({
  supported: false,
  playerActive: false,
  inPictureInPicture: false,
});
