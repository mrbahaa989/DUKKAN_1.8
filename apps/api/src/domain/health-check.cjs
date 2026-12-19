'use strict';

async function checkDatabase(pool) {
  if (!pool || typeof pool.query !== 'function') {
    return { ready: false, dependency: 'postgres' };
  }
  try {
    await pool.query('select 1');
    return { ready: true, dependency: 'postgres' };
  } catch {
    return { ready: false, dependency: 'postgres' };
  }
}

module.exports = { checkDatabase };
