export const memoryKeyForUi=(value:string)=>value.replaceAll('\\','/').replace(/\/$/,'').toLocaleLowerCase('en-US');
