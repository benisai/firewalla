'use strict';

// Shared with DataUsageSensor.checkMonthlyDataUsage. Bytes in both directions
// count toward the plan. Above 100% there is one alarm level per period.
function dataPlan(totalDownload,totalUpload,total) {
  const usage=totalDownload+totalUpload;
  const percentage=usage/total;
  const level=Math.floor(percentage*10);
  return {percentage,level:level>=10?'over':level,usage};
}
module.exports={dataPlan};
