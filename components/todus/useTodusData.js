import MeteorBase from "@meteorrn/core";

import {
  TodusChannelPubs,
  TodusChannels,
  TodusContacts,
  TodusConversations,
  TodusMessages,
  TodusRooms,
  TodusStatus,
  TodusStatuses,
  TodusTyping,
} from "./todusCollections";

const Meteor = /** @type {typeof MeteorBase & { useTracker: typeof import('@meteorrn/core').useTracker }} */ (
  MeteorBase
);

const byLastAtDesc = (a, b) => new Date(b.lastAt) - new Date(a.lastAt);

// ---- real: publicaciones de Meteor ------------------------------------------
const useLiveLists = () =>
  Meteor.useTracker(() => {
    const allowed = Meteor.user()?.tieneAccesoTodus === true;
    const status = Meteor.subscribe("todus.status");
    if (allowed) {
      Meteor.subscribe("todus.conversations");
      Meteor.subscribe("todus.contacts");
      Meteor.subscribe("todus.groups");
      Meteor.subscribe("todus.channels");
      Meteor.subscribe("todus.statuses");
      Meteor.subscribe("todus.typing");
    }
    return {
      ready: status.ready(),
      status: TodusStatus.findOne(),
      conversations: TodusConversations.find({}).fetch().sort(byLastAtDesc),
      contacts: TodusContacts.find({}).fetch(),
      rooms: TodusRooms.find({ left: { $ne: true } }).fetch(),
      channels: TodusChannels.find({ left: { $ne: true } }).fetch().sort(byLastAtDesc),
      statuses: TodusStatuses.find({}, { sort: { createdAt: -1 } }).fetch(),
      typing: TodusTyping.find({}).fetch(),
    };
  }, []);

const useLiveMessages = (peerJid, limit) =>
  Meteor.useTracker(() => {
    Meteor.subscribe("todus.messages", peerJid, limit);
    const typing = TodusTyping.findOne({ peerJid });
    return {
      messages: TodusMessages.find({ peerJid }, { sort: { timestamp: -1 }, limit }).fetch(),
      typingFrom: typing ? typing.senderJid || peerJid : null,
    };
  }, [peerJid, limit]);

const useLiveChannelPubs = (chJid, limit) =>
  Meteor.useTracker(() => {
    const sub = Meteor.subscribe("todus.channelPubs", chJid, limit);
    return {
      ready: sub.ready(),
      pubs: TodusChannelPubs.find({ chJid }, { sort: { timestamp: -1 }, limit }).fetch(),
      channel: TodusChannels.findOne({ jid: chJid }),
    };
  }, [chJid, limit]);

export const useTodusLists = useLiveLists;
export const useTodusMessages = useLiveMessages;
export const useTodusChannelPubs = useLiveChannelPubs;
