// Empty stand-in for modules that need a database / Next runtime in pure-logic tests.
module.exports = new Proxy({}, { get: () => () => ({}) });
