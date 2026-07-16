'use strict';
console.log('process.type:', process.type);
console.log('process.versions.electron:', process.versions.electron);
// Check Module._load override for 'electron' identifier  
const Module = require('module');
const orig = Module._load;
Module._load = function(req, parent, isMain) {
  const result = orig.call(this, req, parent, isMain);
  if (req === 'electron') {
    console.log('electron _load result type:', typeof result, typeof result === 'object' ? Object.keys(result||{}).slice(0,5) : result);
  }
  return result;
};
const { app } = require('electron');
console.log('app:', typeof app);
