// Public configuration. NEVER put secret keys in this file.
// apiUrl is the API worker URL; turnstileSiteKey is the public site key for bot protection.
// It is intentionally visible; its secret counterpart belongs only in the worker.
// If apiUrl is empty, the site runs in demo mode.
window.APP_CONFIG = {
  apiUrl: '',
  turnstileSiteKey: '',
  operator: 'Kalocsai programok (üzemeltető neve és elérhetősége ide)',
  contactEmail: 'kapcsolat@SAJAT-DOMAIN.hu',
};
