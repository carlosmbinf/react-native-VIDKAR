import MeteorBase from "@meteorrn/core";

import {
  TodusContacts,
  TodusConversations,
  TodusMessages,
  TodusRooms,
  TodusStatus,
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
    }
    return {
      ready: status.ready(),
      status: TodusStatus.findOne(),
      conversations: TodusConversations.find({}).fetch().sort(byLastAtDesc),
      contacts: TodusContacts.find({}).fetch(),
      rooms: TodusRooms.find({ left: { $ne: true } }).fetch(),
    };
  }, []);

const useLiveMessages = (peerJid, limit) =>
  Meteor.useTracker(() => {
    Meteor.subscribe("todus.messages", peerJid, limit);
    return {
      messages: TodusMessages.find({ peerJid }, { sort: { timestamp: -1 }, limit }).fetch(),
      typingFrom: null,
    };
  }, [peerJid, limit]);

export const useTodusLists = useLiveLists;
export const useTodusMessages = useLiveMessages;
