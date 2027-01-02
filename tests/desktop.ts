export const desktop = { width: 1920, height: 900 };
export const desktopSetups = [
  {
    screen: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    windowed: desktop,
  },
  {
    screen: { width: 2560, height: 1440 },
    deviceScaleFactor: 1.5,
    windowed: { width: 2560, height: 1260 },
  },
];
export const desktopViewports = desktopSetups.flatMap(
  ({ screen, windowed }) => [windowed, screen],
);
