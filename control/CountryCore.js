'use strict';

// CountryUpdater identifiers shared with the offline policy compiler.
function getCategory(code) {
  return `country:${code.toUpperCase()}`;
}
function getCountry(category) {
  return category.substring(8);
}
module.exports={getCategory,getCountry};
