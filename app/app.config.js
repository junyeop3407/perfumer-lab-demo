// app.json을 그대로 쓰고, EXPO_BASE_URL이 있으면 하위 경로(GitHub Pages: /perfumer-lab-demo)를 더한다.
// 카탈로그 주소(src/config.ts catalogFile)도 같은 EXPO_BASE_URL을 따른다.
module.exports = ({ config }) => {
  const base = process.env.EXPO_BASE_URL;
  if (!base) return config;
  return { ...config, experiments: { ...config.experiments, baseUrl: base } };
};
