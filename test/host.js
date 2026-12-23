const assert = require('node:assert/strict')
const vscode = require('vscode')

exports.run = async () => {
  const extension = vscode.extensions.getExtension('lkzcover.datacrab')
  assert.ok(extension)
  await extension.activate()
  const registered = await vscode.commands.getCommands()
  for (const { command } of extension.packageJSON.contributes.commands) assert.ok(registered.includes(command))
  await vscode.commands.executeCommand('datacrab.open')
  await vscode.commands.executeCommand('datacrab.add')
  await new Promise(resolve => setTimeout(resolve, 1000))
  console.log('DataCrab activated and opened in VS Code')
}
