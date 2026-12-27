// Spec files can share one page, and the app remembers choices in localStorage, so nothing saved by one test may reach the next.
beforeEach(() => localStorage.clear());
