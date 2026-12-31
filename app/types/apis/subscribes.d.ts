export interface SubscribeSource {
  id: number;
  name: string;
  avatar: string | null;
  contentCount: number;
}

export interface SubscribePost {
  id: number;
  subscribeId: number;
  subscribeName: string;
  subscribeAvatar: string | null;
  title: string;
  link: string;
  description: string | null;
  cover: string | null;
  pubDate: string | null;
}
