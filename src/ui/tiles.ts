/* ui.tiles — glue between ui.tile and the application services, so features
   build tiles with one call and all respect the same preferences. */
XR.define("ui.tiles", ["ui.tile", "ui.postMenu", "app.media", "app.activity", "app.catalog", "app.actions", "app.prefs", "app.ports.mediaResolver", "app.ports.platform"],
  function (tile: TileModule, postMenu: PostMenuModule, media: MediaModule, activity: ActivityModule, catalog: CatalogModule, actions: ActionsModule, prefs: PrefsModule, resolver: MediaResolverPort, platform: PlatformPort) {
    "use strict";
    const ctx: TileContext = {
      thumb: (m, w) => media.thumb(m, w),
      still: (m, w) => media.still(m, w),
      avatar: (p, px) => media.avatar(p, px),
      lazy: (img, src) => media.lazy(img, src),
      unlazy: (img) => media.unlazy(img),
      isSeen: (id) => activity.isSeen(id),
      isStarred: (id) => activity.isStarred(id),
      progressOf: (p) => activity.progressOf(p),
      progressEntry: (id) => activity.progressEntry(id),
      kindOf: (p) => catalog.ctx.kindOf(p),
      sources: (m) => resolver.sources(m, { localDir: prefs.get("localMediaDir") }),
    };
    /**
     * make(post, { ids, index, label, width, shape, info, selectActive, onToggleSelect, isSelected })
     * ids/index/label describe the list the tile belongs to (for Watch/Viewer context).
     * selectActive()/onToggleSelect/isSelected opt the tile into library bulk-select mode.
     */
    function make(post: Post, o: TilesMakeOptions = {}): TileHandle {
      const ids = o.ids || [post.id];
      const index = o.index ?? 0;
      const meta = { label: o.label || "" };
      return tile.createTile(post, ctx, {
        width: o.width || 240, index,
        shape: o.shape || prefs.get("tileShape"),
        info: o.info || prefs.get("tileInfo"),
        blur: prefs.get("blur"), seenDim: prefs.get("seenDim"),
        hoverPreview: o.hoverPreview ?? (prefs.get("hoverPreview") && hoverUI()),
        peek: o.peek ?? true,
        lazy: o.priority ? false : o.lazy !== false,
        priority: !!o.priority,
        onOpen: o.onOpen || ((p, e) => actions.open(ids, index, meta, (e as MouseEvent).shiftKey || (e as MouseEvent).altKey ? "watch" : prefs.get("tileOpens"))),
        onMenu: (p, e) => postMenu.open(p, e, { ids, index, label: meta.label }),
        onStar: (p) => actions.star(p),
        onHide: (p) => actions.hide(p),
        onCreator: (u) => actions.goCreator(u),
        tag: o.tag,
        vibrate: (ms) => platform.vibrate?.(ms),
        selectActive: o.selectActive,
        onToggleSelect: o.onToggleSelect,
        isSelected: o.isSelected,
      });
    }
    const aspectOf = (post: Post): number => tile.aspectFor(post, prefs.get("tileShape"));
    /* Same capability the tile itself uses: a touchscreen laptop with a mouse
       keeps hover UI and does not reserve the phone metadata strip. */
    const hoverUI = (): boolean => (platform.canHover ? platform.canHover() : !platform.isTouch());
    /* Reserved strip height under the artwork. The strip is in-flow on touch
       (44px creator row + optional caption) and for tileInfo=always; on desktop
       hover it overlays, so it reserves nothing. Constants mirror tiles.css:
       padding-top 8 + row (44 touch / 24 desktop) + caption (6 gap + 2×18px). */
    const infoHeight = (post?: Post): number => {
      const info = prefs.get("tileInfo");
      if (info === "never") return 0;
      const touchy = platform.isTouch() || innerWidth < 768;
      if (info !== "always" && !touchy) return 0;
      return 8 + (touchy ? 44 : 24) + (post?.text ? 42 : 0);
    };
    return { make, ctx, aspectOf, infoHeight };
  });
