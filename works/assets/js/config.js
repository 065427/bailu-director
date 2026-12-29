/* ==========================================================================
   信使来送信 · 作品集 — site config
   --------------------------------------------------------------------------
   作品直接上传到仓库根目录的「原画 / 设定 / 模型」文件夹即可。
   页面读取 GitHub 仓库的文件树自动生成作品列表，不需要改这里的代码。
   只有换仓库、换分支或调整栏目顺序时，才需要改下面几项。
   ========================================================================== */
window.WORKS_CONFIG = {
  owner: "065427",
  repo: "bailu-director",
  branch: "main",

  /* 从 /works/ 指向仓库根目录（作品文件夹所在的位置） */
  contentBase: "../",
  /* GitHub 仓库地址，用于每个作品的「查看原文件」链接 */
  githubBase: "https://github.com/065427/bailu-director",
  /* 自托管的 model-viewer：模型文件夹里的 .glb 可以在弹层里旋转查看 */
  modelViewerUrl: "assets/vendor/model-viewer.min.js",

  allDescription: "原画、设定、模型都在这里。",

  categories: [
    {
      id: "原画",
      slug: "art",
      no: "01",
      en: "ORIGINAL ART",
      short: "ART",
      monthly: false,
      description: "角色、立绘、载具、场景和道具的原画。",
      empty: "还没有上传这个分类的作品。"
    },
    {
      id: "设定",
      slug: "design",
      no: "02",
      en: "CONCEPT & DESIGN",
      short: "DESIGN",
      monthly: true,
      description: "角色、场景、服饰等设定稿，每月更新一次。",
      empty: "还没有上传这个分类的作品。"
    },
    {
      id: "模型",
      slug: "model",
      no: "03",
      en: "3D & MODEL",
      short: "MODEL",
      monthly: false,
      description: "模型渲染图、转面图，以及可以旋转查看的 GLB 文件。",
      empty: "还没有上传这个分类的作品。"
    }
  ]
};
