// 音乐换源映射：把某个平台的歌曲改到另一个平台取音频
//
// 键是原平台的 song id（网易云的 url_id），值指定新的取音频平台与该平台下的 id。
// 封面与歌词仍沿用原平台，只换音频源 —— 换源平台的封面接口给的多是歌手头像而非专辑图。
export interface MusicSourceOverride {
  /** 取音频的平台：netease / tencent / kugou / kuwo / baidu */
  server: string;
  /** 该平台下的歌曲 id（网易云=数字 id，酷狗=hash，QQ=mid，酷我=rid） */
  url_id: string;
  /** 备注：歌名 - 歌手，方便人工核对映射 */
  name?: string;
}

/** 映射文件内容：原平台 song id → 换源信息 */
export type MusicOverrideMap = Record<string, MusicSourceOverride>;
