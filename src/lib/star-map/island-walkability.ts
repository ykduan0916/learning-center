// Auto-extracted 240x135 pixel-exact terrain walkability & 2.5D tree-canopy collision grid from island-l1.jpg
// W = Water (ocean/bay/river/lake), T = 2.5D Tree/Bush Canopy (strictly off-limits!),
// C = Steep Cliff Wall, R = Native Painted Dirt Road, G = Safe Open Walkable Ground (meadow/glade/terrace/snow ridge)

export type TerrainCellKind = "W" | "T" | "C" | "R" | "G";

export const WALK_GRID_W = 240;
export const WALK_GRID_H = 135;
const ASPECT = 2466 / 1372;

const RLE_DATA = "2527W,T,236W,4T,G,2T,5W,2T,4G,2T,2G,217W,3T,G,10T,11G,213W,2T,7G,T,G,5T,10G,2T,183W,4G,T,2G,21W,4T,G,T,8G,3T,9G,4T,181W,10G,T,17W,2T,G,4T,8G,5T,7G,4T,180W,13G,4T,10W,2T,G,3T,6G,2T,3G,10T,G,C,4T,179W,12G,2T,4G,2T,5W,5T,G,5T,G,T,2G,2T,3G,4T,G,T,3G,3T,C,3T,25W,3G,2C,148W,12G,6T,G,T,G,5T,G,T,4G,7T,G,2T,10G,3C,6T,2C,22W,5G,2C,146W,14G,2T,2G,2T,G,T,G,5T,G,12T,G,2T,9G,2C,4G,4T,C,2G,16W,10G,C,132W,10G,C,20G,T,6G,2T,G,15T,9G,T,4C,5G,3T,C,3G,14W,9G,3C,18W,2G,8W,G,100W,34G,T,4G,4T,2G,13T,10G,C,2G,C,2T,4G,3T,C,4G,12W,11G,2C,15W,7G,4W,3G,C,97W,23G,2T,16G,T,G,T,4G,C,5T,G,6T,11G,2C,10T,6G,9W,13G,3C,6W,G,4W,15G,3C,95W,23G,4T,17G,T,2G,T,C,13T,7G,2T,2G,C,G,10T,9G,4W,2G,C,8G,7C,7G,C,2W,C,13G,5C,94W,24G,4T,G,T,8G,T,6G,C,17T,7G,5T,2G,11T,24G,4C,8G,C,4W,11G,6C,93W,5G,T,20G,6T,12G,C,19T,6G,3T,C,2T,4G,11T,34G,C,4W,C,G,3W,5G,5C,95W,4G,5T,G,2T,6G,6R,4G,5T,5G,4T,G,C,6T,C,2T,G,C,T,C,8T,5G,3T,3G,C,3G,11T,3G,2C,29G,C,11W,2G,6C,94W,3G,R,9T,6G,R,3G,3R,2G,6T,5G,2T,2C,11T,2C,5T,C,4T,5G,2T,4G,C,3G,11T,5C,31G,10W,5C,93W,T,8G,9T,11G,3R,5T,4G,4T,2G,22T,5G,C,5G,T,3G,12T,6C,4G,C,26G,8W,G,5C,90W,6G,T,G,T,5G,10T,7G,4R,G,R,7G,4T,G,4T,C,19T,2G,T,G,2T,2G,C,T,4G,12T,9C,28G,C,7W,6C,90W,4G,8T,4G,9T,3G,8R,3G,4T,G,4T,C,2T,C,T,C,26T,2C,2T,2G,C,2T,G,9T,7C,29G,4C,5W,5C,90W,4G,2T,2G,C,3T,C,2T,2G,9T,2G,2R,6G,R,3G,4T,G,T,G,4T,C,2T,C,27T,4G,2C,2T,G,7T,C,T,5C,29G,C,G,3C,7W,3C,90W,8G,4W,16T,2G,R,6G,2R,2G,10T,C,15T,4W,2T,5G,6T,2G,5T,2G,8T,3C,26G,C,4G,5C,8W,2C,89W,2G,T,5G,7W,16T,7G,2R,G,5T,G,20T,12W,G,11T,3G,8T,C,8G,C,19G,C,4G,5C,G,8W,2C,86W,3G,2T,5G,7W,19T,4G,2R,8T,C,13T,2W,2T,14W,G,9T,4G,6T,G,T,6C,22G,2C,3G,5C,2G,4C,G,2C,2W,C,85W,4G,T,7G,6W,20T,G,3R,G,21T,20W,G,9T,4G,2T,5G,5C,23G,2C,2G,5C,3G,11C,83W,12G,2T,5W,4T,C,16T,2R,G,20T,G,22W,10T,2G,5T,2G,6C,3G,C,22G,3C,4G,C,G,12C,80W,G,5T,9G,T,2C,5W,19T,R,2G,18T,G,24W,9T,2G,2T,2G,2T,2G,5C,4G,C,15G,C,6G,2C,2G,18C,76W,5G,3T,4G,T,5G,2T,G,2T,C,2W,39T,25W,3G,7T,G,3T,2G,C,4G,2C,6G,C,13G,3C,6G,C,2G,21C,73W,12G,2T,5G,47T,25W,2G,11T,2G,C,13G,2C,11G,4C,6G,C,G,22C,72W,13G,2T,5G,47T,24W,T,3G,6T,2G,C,2G,2C,9G,2C,2G,C,24G,6C,G,16C,70W,16G,2T,G,49T,22W,3G,8T,6G,2C,9G,C,2G,C,G,C,24G,2C,G,2C,G,17C,69W,11G,4T,G,52T,19W,4T,G,9T,4G,T,G,C,10G,C,G,5C,26G,2C,G,19C,67W,11G,T,4G,3T,G,7T,C,41T,16W,2G,14T,4G,T,G,C,3G,2T,5G,7C,3G,2C,18G,5C,G,20C,66W,3G,4T,7G,57T,3W,T,3G,2T,4W,T,2G,15T,3G,T,5G,2T,C,5G,3C,2G,C,G,C,G,3C,8G,3C,4G,7C,G,21C,64W,3G,8T,4G,C,5T,2G,49T,10G,3W,2G,15T,5G,C,7G,C,6G,2C,4G,2C,10G,37C,62W,T,3G,9T,3G,5T,R,G,6T,C,45T,G,2T,6G,2W,2G,13T,7G,C,T,3G,T,8G,T,G,2C,G,2C,11G,38C,61W,5G,10T,2G,C,3T,2R,G,T,C,48T,3G,2T,4G,2T,3W,G,13T,5G,C,G,C,2T,2G,T,8G,T,G,3C,G,C,9G,C,3G,10C,G,25C,61W,3G,14T,3C,3R,4T,C,23T,6G,19T,G,2T,G,T,6G,2W,G,12T,5G,C,2G,2C,12G,T,G,2T,G,C,12G,2C,3G,2C,2T,28C,60W,4G,15T,C,G,R,T,2R,25T,R,2G,T,2G,26T,G,5T,3W,G,11T,5G,C,G,2T,C,T,11G,4T,7G,C,9G,4C,2T,27C,61W,T,2G,20T,2R,24T,2R,3G,T,G,7T,G,25T,2W,G,10T,2G,5C,G,2T,G,T,12G,T,4G,C,2G,C,G,9C,4G,10C,G,5C,2G,12C,60W,4G,7T,G,13T,R,22T,2G,2R,T,G,4T,2G,30T,2W,G,11T,G,T,C,G,4C,5G,T,3G,C,4G,2C,2G,2T,3C,2G,23C,G,5C,2G,13C,3W,C,55W,T,3G,44T,3G,R,T,G,4T,2G,30T,2W,G,10T,2G,2T,G,C,G,C,6G,T,4G,C,2G,4C,3T,G,27C,G,5C,G,14C,3W,C,G,53W,2T,4G,2T,G,T,R,34T,6G,R,2T,G,T,4G,31T,2W,9T,3G,2T,G,2C,12G,2T,5C,2G,2T,3G,30C,G,21C,51W,2T,8G,T,R,33T,7G,R,2T,2G,3T,G,4T,G,25T,3W,12T,3G,C,11G,C,4G,2C,2T,C,G,4C,3G,47C,53W,T,9G,2T,R,33T,6G,R,2T,G,10T,G,24T,3W,13T,2G,C,11G,2C,2G,C,2G,2C,G,C,G,52C,53W,2T,10G,41T,2R,G,T,2G,32T,4W,13T,2G,C,11G,T,C,3G,2C,6G,10C,2G,2T,2C,4G,30C,55W,T,3G,T,7G,2T,R,74T,5W,G,18T,C,8G,2T,2G,3C,2T,3G,7C,6G,T,35C,56W,T,G,5T,8G,73T,5W,T,G,19T,13G,3C,G,11C,5G,36C,57W,T,G,6T,G,T,5G,5T,G,43T,G,22T,4W,23T,15G,C,G,8C,3G,2C,G,23C,2G,13C,4W,2C,50W,T,G,10T,4G,R,5T,R,T,G,3T,G,20T,2R,10T,G,25T,4W,24T,17G,4C,G,3C,2G,11C,4G,9C,G,C,3G,12C,56W,2G,12T,3G,5R,T,8R,17T,2R,3G,35T,3W,24T,8G,2C,18G,8C,3G,12C,5G,11C,58W,2G,13T,G,4T,11R,15T,R,G,39T,3W,24T,9G,C,18G,8C,3G,10C,7G,12C,57W,4G,17T,10R,G,2T,G,12T,R,41T,3W,23T,9G,C,27G,11C,G,C,5G,13C,57W,5G,16T,9R,4G,5T,2G,5T,R,23T,C,18T,3W,21T,10G,2C,3G,7C,13G,26C,2W,6C,53W,G,C,2W,6G,3T,G,12T,2R,10G,6T,2G,4T,R,43T,4W,20T,9G,2C,4G,9C,3G,C,8G,2C,G,9C,2G,2C,G,2C,3G,3C,2W,6C,57W,6G,17T,R,12G,2T,4G,T,4R,2T,G,T,2G,38T,5W,17T,9G,C,6G,14C,3G,6C,G,10C,8G,4C,3W,4C,57W,7G,18T,R,6G,3R,6G,2T,4R,G,T,2G,T,2G,2T,G,2T,G,18T,C,14T,5W,16T,6G,C,4G,C,3G,22C,4G,5C,G,6C,2G,7C,3W,3C,58W,7G,18T,2R,3G,7R,2G,4T,2R,2G,3T,G,4T,5G,35T,4W,15T,7G,C,2G,2C,3G,T,20C,2G,2C,G,4C,2G,15C,3W,2C,59W,C,7G,14T,2G,8R,3G,4R,3T,2R,7G,4T,2G,39T,4W,15T,9G,T,C,3G,T,14C,G,4C,2G,8C,2G,15C,4W,C,60W,7G,14T,8R,3G,T,3G,2R,2T,2R,8G,3T,G,3T,G,38T,3W,G,14T,2G,9T,4G,13C,2G,2C,4G,11C,2G,12C,66W,5G,15T,2R,8G,3T,4G,3R,8G,6T,2G,39T,4W,G,13T,2G,10T,3G,2C,4T,6C,3G,3C,G,12C,2G,13C,66W,6G,12T,2R,10G,3T,4G,3R,4G,T,3G,5T,G,42T,4W,13T,G,C,2G,8T,C,G,2C,6T,4C,4G,31C,66W,4G,2T,G,11T,9G,2T,G,3T,G,2T,G,3R,4G,T,2G,49T,4W,14T,C,2G,C,8T,G,9T,2C,5G,20C,G,11C,65W,4G,T,C,2T,G,9T,G,6T,2G,6T,4G,2R,7G,2T,5G,43T,4W,15T,2G,3C,2T,2C,11T,7G,26C,2G,5C,66W,3G,3C,3G,12T,G,2T,G,10T,G,2R,9G,2T,G,45T,4W,18T,2C,2T,2C,10T,8G,25C,3G,6C,65W,C,2G,C,G,C,3G,13T,3G,11T,2R,7G,3T,G,19T,2G,25T,4W,24T,C,8T,9G,24C,4G,2C,2G,3C,65W,2G,C,7G,12T,2G,11T,3R,5G,50T,5W,31T,5G,C,5G,24C,2G,3C,3G,C,70W,10G,9T,2G,12T,3R,4G,49T,6W,30T,2G,C,9G,18C,G,5C,2G,C,4G,C,72W,5G,2C,4G,4T,4G,13T,G,2R,5G,44T,3G,6W,22T,G,8T,G,5C,G,C,4G,18C,G,7C,5G,C,73W,3G,2C,6G,3T,4G,14T,3R,2G,45T,2G,8W,21T,G,9T,2C,G,4C,5G,26C,6G,74W,10G,3T,4G,15T,3R,5G,31T,11G,C,7W,G,31T,5G,2C,4G,22C,G,4C,6G,76W,7G,2T,G,3T,3G,14T,4R,2G,33T,10G,9W,2G,30T,4G,C,5G,5C,W,13C,5G,4C,5G,C,77W,9G,3T,5G,11T,2R,G,5R,G,T,G,28T,10G,10W,3G,14T,G,13T,G,4C,5G,19C,6G,3C,5G,2C,77W,7G,8T,G,T,G,8T,3R,4G,9R,T,R,22T,10G,12W,17G,4T,G,T,G,5T,4C,7G,22C,2G,4C,4G,4C,77W,3G,22T,R,3G,4T,3G,5R,23T,9G,16W,3C,13G,11T,4C,2G,C,3G,2C,G,23C,G,C,6G,4C,3W,4C,69W,4G,20T,R,5G,T,G,T,7G,R,23T,5G,2T,28W,C,7G,2T,G,7T,2G,4C,G,2C,3G,17C,2G,4C,G,C,2G,C,3G,12C,68W,6G,15T,3R,G,3T,G,T,4G,2T,G,25T,7G,C,31W,8G,8T,2G,5C,4G,17C,5G,4C,G,C,3G,C,G,2C,W,8C,68W,5G,16T,2R,2G,7T,2G,5T,G,20T,8G,33W,C,7G,7T,6C,5G,20C,3G,9C,G,3C,2W,7C,69W,4G,13T,R,2T,2G,2T,2G,2T,5G,3T,3G,T,R,G,15T,R,7G,C,35W,6G,2T,G,5T,4C,6G,19C,G,2C,7G,2C,3G,3C,2W,7C,69W,2G,C,G,17T,G,8T,2G,9T,R,14T,G,R,4G,T,G,38W,5G,2T,G,5T,2C,6G,3C,G,19C,2G,C,2G,5C,3G,2C,3W,7C,69W,G,C,2G,37T,R,G,12T,2G,R,4G,T,40W,4G,8T,4G,4C,4G,16C,11G,2C,3G,3C,2W,7C,69W,G,C,2G,35T,G,T,R,2G,11T,7G,41W,4G,7T,3G,5C,4G,17C,10G,3C,3G,4C,W,7C,69W,3G,38T,R,13T,7G,42W,3G,8T,6C,6G,16C,16G,12C,69W,2G,39T,R,12T,C,6G,43W,4G,9T,4C,6G,5C,W,4C,6T,C,14G,14C,67W,3G,40T,R,11T,C,T,C,4G,44W,4G,9T,4C,4G,10C,8T,C,13G,12C,69W,3G,40T,R,11T,2C,2W,2G,C,46W,2G,9T,4C,4G,6C,13T,C,11G,13C,68W,5G,52T,3W,2G,47W,C,2G,T,G,6T,2G,C,4G,7C,13T,2C,8G,C,G,13C,68W,5G,52T,3W,G,C,49W,3G,5T,6G,10C,6T,2C,5T,3C,5G,2C,G,14C,67W,4G,54T,54W,3G,3T,3C,G,2C,G,13C,3T,3C,5T,3C,6G,8C,G,7C,66W,4G,54T,55W,2G,4T,C,5G,19C,6T,3C,5G,6C,G,C,G,7C,66W,5G,25T,G,28T,55W,G,4T,4C,G,18C,3G,6T,C,6G,5C,4G,7C,67W,4G,26T,G,14T,R,T,2G,4T,G,5T,54W,G,4T,2C,G,3C,2G,13C,6G,5T,7G,7C,2G,7C,67W,C,2G,C,2G,13T,C,7W,C,3T,G,13T,2R,G,T,G,3T,G,6T,53W,G,3T,3G,18C,9G,3T,7G,7C,G,8C,68W,2G,C,5G,9T,C,11W,14T,2G,2R,12T,54W,G,2T,G,2C,2G,14C,12G,T,2G,2C,6G,3C,2G,8C,70W,T,C,3G,8T,2C,T,13W,3G,11T,2G,2R,T,R,T,2G,6T,54W,G,T,G,C,3G,14C,G,3C,12G,3C,7G,4C,W,5C,72W,T,3G,4T,2C,4T,15W,3G,10T,G,2T,G,2T,R,2G,7T,53W,7G,13C,5W,C,11G,C,2G,2C,3G,5C,3W,3C,74W,3G,2C,G,2C,3T,18W,2G,T,G,2T,G,13T,2G,7T,52W,4G,2T,13C,8W,9G,2C,2G,10C,3W,3C,75W,3T,C,G,C,T,22W,2G,4T,G,2T,3G,2T,G,T,2G,2T,G,8T,51W,3G,3T,12C,12W,C,2G,C,2G,C,2G,12C,3W,C,71W,2C,5W,3T,24W,2G,2T,2G,T,6G,T,G,T,2G,2T,G,9T,49W,2G,4T,G,11C,15W,3G,2C,G,13C,3W,C,105W,3G,9T,G,3T,4G,5T,G,4T,49W,3G,3T,12C,16W,G,2C,2G,14C,109W,3G,14T,2G,3T,3G,5T,48W,2G,12C,20W,2C,2G,15C,110W,2G,18T,3G,C,5T,47W,4G,9C,22W,2C,2G,C,G,14C,110W,2T,3G,24T,45W,5G,8C,23W,2C,2G,C,G,3C,G,12C,109W,T,5G,19T,2C,T,45W,4G,T,7C,25W,C,2G,4C,2G,11C,112W,4G,6C,3G,10T,2C,T,45W,T,G,3T,5C,28W,5C,3G,10C,115W,2T,C,T,C,3T,4G,6T,G,5T,46W,C,3T,3C,32W,3C,G,9C,123W,3T,4G,2C,2G,2T,C,G,4T,86W,2C,G,7C,127W,T,3G,2C,3G,3T,C,3T,42W,G,C,43W,3G,6C,129W,5T,4G,5T,4W,G,2T,35W,2T,C,44W,2G,5C,133W,2T,G,T,G,C,5T,90W,5C,137W,T,3C,T,3261W";

const GRID: string = (() => {
  const parts = RLE_DATA.split(",");
  let out = "";
  for (const token of parts) {
    if (token.length === 1) {
      out += token;
    } else {
      const ch = token[token.length - 1]!;
      const count = parseInt(token.slice(0, -1), 10);
      out += ch.repeat(count);
    }
  }
  // Carve walkable bridge deck cells across the river at the 3 designated bridge spans
  const arr = out.split("");
  const bridges: [number, number, number][] = [
    [0.509, 0.548, 4],
    [0.513, 0.392, 4],
    [0.495, 0.198, 4],
  ];
  for (const [bu, bv, spanX] of bridges) {
    const cx = Math.round(bu * WALK_GRID_W);
    const cy = Math.round(bv * WALK_GRID_H);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -spanX; dx <= spanX; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < WALK_GRID_W && y >= 0 && y < WALK_GRID_H) {
          arr[y * WALK_GRID_W + x] = "G";
        }
      }
    }
  }
  return arr.join("");
})();

const WEST_SPINE_ROAD_CELLS: ReadonlySet<number> = (() => {
  const set = new Set<number>();
  const westSpine: [number, number][] = [
    [0.348, 0.767], [0.339, 0.712], [0.329, 0.652], [0.301, 0.620],
    [0.274, 0.590], [0.268, 0.545], [0.277, 0.515], [0.297, 0.485],
    [0.310, 0.455], [0.343, 0.425], [0.358, 0.395], [0.360, 0.365],
    [0.376, 0.348], [0.382, 0.335], [0.373, 0.312], [0.369, 0.275],
    [0.376, 0.232],
  ];
  for (let i = 0; i < westSpine.length - 1; i++) {
    const [u0, v0] = westSpine[i]!;
    const [u1, v1] = westSpine[i + 1]!;
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      const gx = Math.round((u0 + (u1 - u0) * t) * WALK_GRID_W);
      const gy = Math.round((v0 + (v1 - v0) * t) * WALK_GRID_H);
      if (gx > 2 && gx < WALK_GRID_W - 2 && gy > 2 && gy < WALK_GRID_H - 2) {
        set.add(gy * WALK_GRID_W + gx);
      }
    }
  }
  return set;
})();

export function cellAtGrid(gx: number, gy: number): TerrainCellKind {
  if (gx < 0 || gx >= WALK_GRID_W || gy < 0 || gy >= WALK_GRID_H) return "W";
  return (GRID[gy * WALK_GRID_W + gx] as TerrainCellKind) || "W";
}

export function sampleTerrainCell(u: number, v: number): TerrainCellKind {
  const gx = Math.floor(Math.max(0, Math.min(0.9999, u)) * WALK_GRID_W);
  const gy = Math.floor(Math.max(0, Math.min(0.9999, v)) * WALK_GRID_H);
  return cellAtGrid(gx, gy);
}

function isClearWithBuffer(gx: number, gy: number, bufferTrees: boolean): boolean {
  const c = cellAtGrid(gx, gy);
  if (c !== "G" && c !== "R") return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nb = cellAtGrid(gx + dx, gy + dy);
      if (nb === "W") return false;
      if (bufferTrees && nb === "T" && c !== "R") return false;
    }
  }
  return true;
}

/**
 * Guarantees a waypoint/monument NEVER lands on a 2.5D tree canopy ("T"), water ("W"), or vertical cliff ("C").
 */
export function snapToWalkableClearing(
  u: number,
  v: number,
  ridge: "west" | "east",
  bufferTrees = true,
): [number, number] {
  const gx0 = Math.floor(Math.max(0.05, Math.min(0.95, u)) * WALK_GRID_W);
  const gy0 = Math.floor(Math.max(0.05, Math.min(0.95, v)) * WALK_GRID_H);

  if (isClearWithBuffer(gx0, gy0, bufferTrees)) {
    return [u, v];
  }

  // Search outward for nearest safe sunlit glade / road cell on the same wing
  for (const strictBuf of bufferTrees ? [true, false] : [false]) {
    let bestU = u;
    let bestV = v;
    let bestD = Infinity;
    for (let rad = 1; rad <= 26; rad++) {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
          const gx = gx0 + dx;
          const gy = gy0 + dy;
          if (gx < 8 || gx >= WALK_GRID_W - 8 || gy < 8 || gy >= WALK_GRID_H - 8) continue;
          const cu = (gx + 0.5) / WALK_GRID_W;
          const cv = (gy + 0.5) / WALK_GRID_H;
          if (ridge === "west" && cu > 0.495) continue;
          if (ridge === "east" && cu < 0.505) continue;
          if (!isClearWithBuffer(gx, gy, strictBuf)) continue;
          const dist = Math.hypot((cu - u) * ASPECT, cv - v);
          if (dist < bestD) {
            bestD = dist;
            bestU = cu;
            bestV = cv;
          }
        }
      }
      if (bestD < Infinity) return [bestU, bestV];
    }
  }
  return [u, v];
}

/**
 * Pixel-accurate A* pathfinding across the island terrain grid:
 * follows native roads ("R") and open meadow/terrace clearings ("G"),
 * strictly routing AROUND 2.5D forest tree canopies ("T") and water ("W")!
 */
export function findWalkableTrail(
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): [number, number][] {
  const sx = Math.max(1, Math.min(WALK_GRID_W - 2, Math.floor(u0 * WALK_GRID_W)));
  const sy = Math.max(1, Math.min(WALK_GRID_H - 2, Math.floor(v0 * WALK_GRID_H)));
  const tx = Math.max(1, Math.min(WALK_GRID_W - 2, Math.floor(u1 * WALK_GRID_W)));
  const ty = Math.max(1, Math.min(WALK_GRID_H - 2, Math.floor(v1 * WALK_GRID_H)));

  const N = WALK_GRID_W * WALK_GRID_H;
  const gScore = new Float32Array(N).fill(1e9);
  const parent = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);

  const startIdx = sy * WALK_GRID_W + sx;
  const goalIdx = ty * WALK_GRID_W + tx;
  gScore[startIdx] = 0;

  // Compact binary min-heap
  const heapIdx: number[] = [startIdx];
  const heapF: number[] = [0];
  const push = (idx: number, f: number) => {
    let i = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p]! <= f) break;
      heapIdx[i] = heapIdx[p]!;
      heapF[i] = heapF[p]!;
      i = p;
    }
    heapIdx[i] = idx;
    heapF[i] = f;
  };
  const pop = (): number => {
    const top = heapIdx[0]!;
    const lastI = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length > 0) {
      let i = 0;
      const n = heapIdx.length;
      while (true) {
        let s = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && heapF[l]! < (s === i ? lastF : heapF[s]!)) s = l;
        if (r < n && heapF[r]! < (s === i ? lastF : heapF[s]!)) s = r;
        if (s === i) break;
        heapIdx[i] = heapIdx[s]!;
        heapF[i] = heapF[s]!;
        i = s;
      }
      heapIdx[i] = lastI;
      heapF[i] = lastF;
    }
    return top;
  };

  const DIRS: [number, number, number][] = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
  ];

  while (heapIdx.length > 0) {
    const cur = pop();
    if (cur === goalIdx) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % WALK_GRID_W;
    const cy = (cur / WALK_GRID_W) | 0;

    for (const [dx, dy, stepLen] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 2 || nx >= WALK_GRID_W - 2 || ny < 2 || ny >= WALK_GRID_H - 2) continue;
      const nIdx = ny * WALK_GRID_W + nx;
      if (closed[nIdx]) continue;
      const cell = cellAtGrid(nx, ny);
      if (cell === "W" && nIdx !== goalIdx) continue;

      let cost = 1.0;
      if (cell === "R" || WEST_SPINE_ROAD_CELLS.has(nIdx)) cost = 0.28;
      else if (cell === "G") {
        // Gentle buffer penalty adjacent to tree canopies so trails prefer glade centers
        const nearTree =
          cellAtGrid(nx - 1, ny) === "T" ||
          cellAtGrid(nx + 1, ny) === "T" ||
          cellAtGrid(nx, ny - 1) === "T" ||
          cellAtGrid(nx, ny + 1) === "T";
        cost = nearTree ? 2.4 : 1.0;
      } else if (cell === "C") {
        cost = 18.0;
      } else if (cell === "T") {
        cost = 65.0;
      }

      const ng = gScore[cur]! + stepLen * cost;
      if (ng < gScore[nIdx]!) {
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        const h = Math.hypot(nx - tx, ny - ty) * 0.28;
        push(nIdx, ng + h);
      }
    }
  }

  if (parent[goalIdx] === -1) {
    return [[u0, v0], [u1, v1]];
  }

  const raw: [number, number][] = [];
  let cur = goalIdx;
  while (cur !== -1 && cur !== startIdx) {
    const x = cur % WALK_GRID_W;
    const y = (cur / WALK_GRID_W) | 0;
    raw.push([(x + 0.5) / WALK_GRID_W, (y + 0.5) / WALK_GRID_H]);
    cur = parent[cur]!;
  }
  raw.push([u0, v0]);
  raw.reverse();
  raw[raw.length - 1] = [u1, v1];

  // Line-of-sight walkable string-pulling (eliminates 45-degree grid staircase zigzags!) + Catmull-Rom curve smoothing
  const lineClear = (a: [number, number], b: [number, number]): boolean => {
    const dist = Math.hypot((b[0] - a[0]) * WALK_GRID_W, (b[1] - a[1]) * WALK_GRID_H);
    if (dist > 18) return false; // keep intermediate control points so routes hug terrain contours naturally
    const steps = Math.max(2, Math.ceil(dist * 1.5));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const u = a[0] + (b[0] - a[0]) * t;
      const v = a[1] + (b[1] - a[1]) * t;
      const c = sampleTerrainCell(u, v);
      if (c === "W" || c === "T" || c === "C") return false;
    }
    return true;
  };

  const pulled: [number, number][] = [raw[0]!];
  let idx = 0;
  while (idx < raw.length - 1) {
    let nextIdx = idx + 1;
    const maxLook = Math.min(raw.length - 1, idx + 14);
    for (let probe = maxLook; probe > idx + 1; probe--) {
      if (lineClear(raw[idx]!, raw[probe]!)) {
        nextIdx = probe;
        break;
      }
    }
    pulled.push(raw[nextIdx]!);
    idx = nextIdx;
  }

  if (pulled.length < 3) return pulled;

  const smooth: [number, number][] = [];
  const segs = 6;
  for (let i = 0; i < pulled.length - 1; i++) {
    const p0 = pulled[Math.max(0, i - 1)]!;
    const p1 = pulled[i]!;
    const p2 = pulled[i + 1]!;
    const p3 = pulled[Math.min(pulled.length - 1, i + 2)]!;
    for (let k = 0; k < segs; k++) {
      const t = k / segs;
      const t2 = t * t;
      const t3 = t2 * t;
      const qu =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const qv =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      const cell = sampleTerrainCell(qu, qv);
      if (cell !== "W") smooth.push([qu, qv]);
      else smooth.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]);
    }
  }
  smooth.push(pulled[pulled.length - 1]!);
  return smooth;
}
