export {}

declare global {
  interface Window {
    ElectronAPI: {
      close: () => void
    }
    api: unknown
  }
}
