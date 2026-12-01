import initialData from "./data.js";
import { createAnalyzer } from "/static/js/save-analyzer.js";

const analyzer = createAnalyzer(initialData, { tabWrapperClass: "tab-button-wrapper" });

function processJson(jsonObj) {
    const unlockedItems = jsonObj.unlockableManager.unlockedItems;
    const variableLists = jsonObj.variableList.serializedGameVariableLists;
    const consolidatedvariableList = []
    variableLists.forEach(variableList => consolidatedvariableList.push(...variableList.variables));

    analyzer.reset();
    const updateSectionData = analyzer.updateSection;

    function checkItemUnlocked(GUID) {
        const item = unlockedItems.find(obj => obj.guid === GUID);
        return item !== undefined;
    }

    function checkVariableFlag(variableName) {
        const variable = consolidatedvariableList.find(variable => variable.name === variableName);
        return Boolean(variable.value);
    }

    updateSectionData("Sukhra's Forge", "Upgrades", 0, (upgrade_guid, _) => {
        return checkItemUnlocked(upgrade_guid);
    });

    updateSectionData("Sukhra's Forge", "Weapons", 0, (weapon_guid, _) => {
        return checkItemUnlocked(weapon_guid);
    });

    updateSectionData("Sukhra's Forge", "Tools", 0, (tool_guid, _) => {
        return checkItemUnlocked(tool_guid);
    });

    updateSectionData("Paachi's Workshop", "Upgrades", 0, (upgrade_guid, _) => {
        return checkItemUnlocked(upgrade_guid);
    });

    updateSectionData("Paachi's Workshop", "Medallion Packs", 0, (pack_guid, _) => {
        return checkItemUnlocked(pack_guid);
    });

    updateSectionData("Paachi's Workshop", "Medallions", 0, (medallion_guid, _) => {
        return checkItemUnlocked(medallion_guid);
    });

    updateSectionData("Progression", "Biomes", 0, (biome_variable, _) => {
        return checkVariableFlag(biome_variable);
    });

    updateSectionData("Progression", "Awakening Stones", 0, (medallion_guid, _) => {
        return checkItemUnlocked(medallion_guid);
    });

    updateSectionData("Laleh's Tent", "Skins", 0, (skin_guid, _) => {
        return checkItemUnlocked(skin_guid);
    });

    analyzer.render("Sukhra's Forge");
}

function parseAndProcessJson(jsonText) {
    let masterJson = {}
    const unlockableMatch = jsonText.match(/UnlockableManagerSaver.*?=\s(.*?)==/s);
    if (unlockableMatch) {
        const unlockableJson = JSON.parse(unlockableMatch[1]);
        masterJson["unlockableManager"] = unlockableJson;
        console.log(unlockableJson);
    }
    const variableListMatch = jsonText.match(/VariableListSaver.*?=\s(.*?)==/s);
    if (variableListMatch) {
        const variablesJson = JSON.parse(variableListMatch[1]);
        masterJson["variableList"] = variablesJson;
        console.log(variablesJson);
    }
    processJson(masterJson);
}

function handleChangeSaveFile(e) {
    const files = e.target.files;
    const validNamePattern = /^global.*\.sav$/;
    var lastSavedFolderFile = null;
    var popSaveGameFile = null;

    if (Array.from(files).length === 0) {
        console.error("No file selected.");
        return;
    }

    var saveFile = files[0];

    if (!saveFile || !validNamePattern.test(saveFile.name)) {
        console.error("Invalid save file.");
        return;
    }

    const saveFileReader = new FileReader();
    saveFileReader.onload = function (event) {
        const data = event.target.result;
        parseAndProcessJson(data);
    }
    saveFileReader.readAsText(saveFile);
}
window.handleChangeSaveFile = handleChangeSaveFile;

analyzer.render("Sukhra's Forge");
