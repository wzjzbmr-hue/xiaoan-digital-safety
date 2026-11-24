// Canonical rectangles use fractions of the ORIGINAL image, xyxy, top-left.
// Never repair an invalid box by swapping, clamping or guessing its units.
export function validBox(box) {
  return Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) &&
    box[0] >= 0 && box[1] >= 0 && box[2] <= 1 && box[3] <= 1 &&
    box[0] < box[2] && box[1] < box[3];
}

export function qwenBox(box) {
  if (!Array.isArray(box) || box.length !== 4 ||
      box.some(x => !Number.isInteger(x) || x < 0 || x > 999)) return null;
  const canonical = box.map(x => x / 1000);
  return validBox(canonical) ? canonical : null;
}

export function pixels(box, width, height) {
  if (!validBox(box) || ![width,height].every(x => Number.isFinite(x) && x > 0)) return null;
  return box.map((value,index) => value * (index % 2 ? height : width));
}

export function containBox(box, image, viewport) {
  const native = pixels(box,image.width,image.height);
  if (!native || ![viewport.width,viewport.height].every(x => Number.isFinite(x) && x > 0)) return null;
  const scale = Math.min(viewport.width/image.width,viewport.height/image.height);
  const left = (viewport.width-image.width*scale)/2;
  const top = (viewport.height-image.height*scale)/2;
  return native.map((value,index) => value*scale + (index%2 ? top : left));
}

export function iou(a,b) {
  if (!validBox(a) || !validBox(b)) return 0;
  const intersection = Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0])) *
    Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
  const area = r => (r[2]-r[0])*(r[3]-r[1]);
  return intersection/(area(a)+area(b)-intersection);
}
