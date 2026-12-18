import { Mongo } from "@meteorrn/core";

// Espejos de solo lectura de lo que publica Meteor (react-download/server/todus).
// Todo cambio pasa por metodos `todus.*`.
export const TodusStatus = new Mongo.Collection("todus_status");
export const TodusConversations = new Mongo.Collection("todus_conversations");
export const TodusContacts = new Mongo.Collection("todus_contacts");
export const TodusRooms = new Mongo.Collection("todus_rooms");
export const TodusMessages = new Mongo.Collection("todus_messages");
// Señales de llamada entrantes (efimeras, publicacion `todus.calls`).
export const TodusCallSignals = new Mongo.Collection("todus_call_signals");
// Estados (24 h), canales y sus publicaciones; "escribiendo…" (efimero).
export const TodusStatuses = new Mongo.Collection("todus_statuses");
export const TodusChannels = new Mongo.Collection("todus_channels");
export const TodusChannelPubs = new Mongo.Collection("todus_channel_pubs");
export const TodusTyping = new Mongo.Collection("todus_typing");
