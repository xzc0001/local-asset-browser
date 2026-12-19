# �����زĿ� �� Local Asset Browser

���������ѡ��ı����ļ������谲װ���������κ��زġ����� ZIP����ѹ���� Chrome �� Edge �� **index.html**��

## ʹ�÷���

1. ��������������С������ļ��С��������ļ�����ǰ�ߵݹ�ʶ����ѡ�е�Ŀ¼������֧��һ�������ļ����µ�����滻��һ��ѡ��
2. ��ࡸ��Դ��������ʽ���飬�����������������Դ�����Ҳ���ʾ�����زģ��Ϸ����л�ȫ����ͼƬ����������Ƶ����Ƶ��
3. ����Ҳ�����ͼ��Ԥ��������������֡���򲥷ţ���Ƶ��ֱ���������Ϸ�������ҳ�룻���������ౣ��ʮ����֮����Լ�������һ����
4. SGL ֧������֤������ͼ��汾��AO ֧������֤��������֡�汾��PAK ��������֧�ֵ����� PCM WAV���������а汾���ܽ�����ղۡ����ޡ�δ֪���ֺ��ܱ������ݲ���򿪡�ZIP ��������ֻ��������ͨ PNG��JPEG��GIF��WebP��WAV��MP3��OGG��MP4��WebM ���Ƿ�ɲ���ȡ�����������

## ��˽�͹���

��ʼΪ�ա��ļ�ʹ������� File API������ר���̰߳������������Ŀ������ API��ң�⡢�ϴ���־û��ļ�Ŀ¼����ǰѡ�񲻳��� 20,000 ���ļ�������ý��Ԥ������ 256 MiB��������Ŀ���������������غʹ�С���ơ��ƶ��������֧��Ŀ¼ѡ��ʱ���õ����ļ���

���� `node build-archive-bundle.mjs` ����ԭ�� Node.js �ؽ�ר���߳̽ű������谲װ�����������Ĳֿ�ֻ�ж���Դ�롢˵��������֤��������Ϸ�ļ�����ԴĿ¼�������زġ���ͼ����԰���

## Quick start

Open **index.html** in Chrome or Edge. Import a folder or files, select an archive on the left, and browse previews on the right. Supported SGL and AO image records and PAK PCM WAV entries are decoded locally; unknown records are not rendered. No files are uploaded. MIT covers the browser source, not the files you open.

