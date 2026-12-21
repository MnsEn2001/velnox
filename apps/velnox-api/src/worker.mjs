import {createHandler} from "../../catalog-next-staging/src/worker.mjs";

export function createVelnoxApi(readRows){
  return createHandler(readRows,{
    role:"velnox_catalog_main_ro",
    objectPrefix:"catalog/fixtures/",
    syntheticOnly:true,
    service:"velnox-api",
  });
}
export default {fetch:createVelnoxApi()};
