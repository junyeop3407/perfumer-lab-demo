import { useLocalSearchParams } from 'expo-router';

import { S } from '@/src/strings.ko';
import { goBack } from '@/src/ui/nav';
import { PerfumeDetail } from '@/src/ui/PerfumeDetail';
import { Header, Screen } from '@/src/ui/Screen';

/** 보관함 [찜]에서 연 향수 상세(5-6c): 조합과 비교하지 않는다(검색에서 연 상세와 같음). 뒤로 = 보관함 [찜] */
export default function PerfumeFromLibrary() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return (
    <Screen needsCatalog>
      <Header title={S.tabLibrary} onBack={goBack} />
      <PerfumeDetail perfumeKey={key ?? ''} />
    </Screen>
  );
}
