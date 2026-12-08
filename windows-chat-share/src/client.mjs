import { defineAttachmentSource } from '@omp-desktop/plugin/server';
import { search, readFile } from './rpc.mjs';

export default function setup(ctx) {
  ctx.addAttachmentSource(defineAttachmentSource({
    id: 'windows-chat-share', title: '微信聊天记录', icon: 'Archive',
    pickerTitle: '选择已分享的聊天记录', searchPlaceholder: '按文件名搜索',
    search, readFile,
  }));
}
