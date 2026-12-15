/** Release capture and optional native stream handles once per client lifetime. */
function createStreamReleaser(adapter) {
  const released=new WeakSet();
  return function releaseStream(stream) {
    if(!stream||released.has(stream))return;
    released.add(stream);
    const tracks=[...stream.getTracks()];
    for(const track of tracks){track.onended=null;track.stop();}
    adapter.releaseStream?.(stream);
  };
}
module.exports={createStreamReleaser};
