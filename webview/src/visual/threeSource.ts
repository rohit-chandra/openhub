import source from 'bundled-text:./three';

/**
 * three.js as a string. The frame has no address to load a file from and the chat's policy lets
 * the chat read none, so this file is a script the chat loads with its nonce, and what it holds is
 * the text that goes inline into the frame.
 */
window.OhThreeSource = source;
