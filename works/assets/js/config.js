/* ==========================================================================
   065427 · 作品集 — site config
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

  allDescription: "原画、设定与模型，都收在这里。按作品日期从新到旧排列。",

  categories: [
    {
      id: "原画",
      slug: "art",
      no: "01",
      en: "ORIGINAL ART",
      short: "DRAWN",
      monthly: false,
      description: "从第一笔开始。角色、载具、场景与道具的原始画面。",
      empty: "第一笔还在路上。等原画入档后，会先出现在这里。"
    },
    {
      id: "设定",
      slug: "design",
      no: "02",
      en: "CONCEPT & DESIGN",
      short: "DEFINED",
      monthly: true,
      description: "把一时的灵感，整理成能继续生长的世界。",
      empty: "本月设定还在整理中，敬请期待。"
    },
    {
      id: "模型",
      slug: "model",
      no: "03",
      en: "3D & MODEL",
      short: "BUILT",
      monthly: false,
      description: "让设定离开纸面。造型、材质与结构的立体呈现。",
      empty: "第一件立体作品正在打磨，很快就能转着看。"
    }
  ]
};
