import initialData from "./data.js";
import { createAnalyzer } from "/static/js/save-analyzer.js";

const analyzer = createAnalyzer(initialData, {
    // Soma flower items show whether they grant a petal or a whole flower
    createItemIcon(value) {
        if (!value.quantity) return null;
        const flowerImg = document.createElement('img');
        flowerImg.src = value.quantity === 4 ? 'full_flower.svg' : 'single_flower.svg';
        flowerImg.width = 20;
        return flowerImg;
    }
});

function processJson(jsonObj) {
    const sceneList = jsonObj.m_list;
    const gameManagerFrames = sceneList.find(obj => obj.m_sceneName === "GameManager").m_entities[0].m_frames;
    const questInfoList = gameManagerFrames.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.QuestSaveDataFrame").m_Data;
    const lootInfoList = gameManagerFrames.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.LootRecorder+LootSaveDataFrame").m_data.m_data;

    const worldItemCounters = gameManagerFrames.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.GameStatsRecorder+GameStatsDataFrame")?.m_worldItemCounters ?? [];

    const challengeSaveData = gameManagerFrames.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.ChallengeManagerSaveDataFrame")
    // Saves from before the Divine Trials update don't have these
    const divineTrialList = challengeSaveData?.m_archstoneGUID ?? [];
    const divineTrialSaveData = challengeSaveData?.m_archstoneSaveData ?? [];

    const entityManager = sceneList.find(obj => obj.m_sceneName === "EntitiesManager");
    const progressionData = entityManager.m_entities[0].m_frames[0].m_dataList.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.PlayerProgressionSubComponent+PlayerProgressionSaveData")?.m_progression;
    const unlockedAbilities = progressionData.m_playerAbilitiesProgressionData.m_unlockedAbilities;
    const unlockedAmulets = progressionData.m_playerStoneOfKnowledgeProgressionData.m_unlockedStoneOfKnowledges;
    const amuletLevels = progressionData.m_playerStoneOfKnowledgeProgressionData.m_stoneLevels;
    const unlockedSkins = progressionData.m_playerSkinProgressionData.m_unlockedSkins.map(obj => obj.m_skin);
    const inventoryProgressionData = progressionData.m_playerInventoryProgressionData;
    const inventoryData = inventoryProgressionData.m_inventory;
    const inventoryList = inventoryData.map(obj => obj.m_itemType);

    const mapSaveData = entityManager.m_entities[0].m_frames[0].m_dataList.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.PlayerMapSubComponent+PlayerMapSaveData");
    const unlockedLevels = mapSaveData.m_uncoveredLevels.map(obj => obj.key);

    analyzer.reset();
    const updateSectionData = analyzer.updateSection;

    function checkQuestCompletion(GUID) {
        const questInfo = questInfoList.find(obj => obj.m_GUID === GUID);
        const questState = questInfo?.m_questElementsFlatList.find(obj => obj["@type"] === "Alkawa.Gameplay.QuestSaveData")?.m_currentState;
        return (questState === "Ended");
    }

    function checkAndUpdateAmuletCompletion(amulet, amuletProps) {
        if (unlockedAmulets.includes(amulet)) {
            amuletProps.level = amuletLevels[unlockedAmulets.indexOf(amulet)];
            return true;
        }
        return false;
    }

    function getObjectFromGUID(item) {
        const [sceneGUID, objectGUID] = item.split("_").map(id => parseInt(id.substring(1)));
        const sceneObj = sceneList.find(obj => obj.m_sceneGUID === sceneGUID);
        const objectObj = (sceneObj?.m_entities ?? []).find(obj => obj.m_objectGUID === objectGUID);
        return objectObj
    }

    function checkChestPickedFromScene(item, itemType) {
        const objectObj = getObjectFromGUID(item);
        const inventorySaveObj = ((objectObj?.m_frames ?? [null])[0]?.m_dataList ?? []).find(obj => obj && obj["@type"] === "Alkawa.Gameplay.InventorySubComponent+InventoryStateInfoSaveData");
        const doesItemExist = (inventorySaveObj?.m_inventoryStateInfoData?.m_items ?? []).find(obj => obj.m_itemType === itemType)?.m_itemAmount;
        return (objectObj !== undefined && !doesItemExist);
    }

    function checkIEPickedFromScene(item) {
        const objectObj = getObjectFromGUID(item);
        const IESaveObj = ((objectObj?.m_frames ?? [null])[0]?.m_dataList ?? []).find(obj => obj && obj["@type"] === "Alkawa.Gameplay.InteractiveElementActionSubComponent+IEASaveData");
        const IEInteracted = (IESaveObj?.m_logicsData ?? []).find(obj => obj["@type"] === "Alkawa.Gameplay.InteractiveElementLogicBase+IELBSaveData")?.m_stateinfoSaveData?.m_alreadyInteracted;
        return (IESaveObj !== undefined && IEInteracted);
    }

    function checkProphecyLootPicked(item) {
        const [itemType, jarCount] = item.split("__");
        const inventoryJars = inventoryData.find(obj => obj.m_itemType === "QuestItem_FrescoElement")?.m_itemAmount ?? 0;
        const collectedJars = inventoryProgressionData.m_itemLootCount.find(obj => obj.key === "QuestItem_FrescoElement")?.value ?? 0;
        const depositedJars = collectedJars - inventoryJars;
        const doesLootExist = lootInfoList.find(obj => obj.m_type === itemType);
        return (depositedJars >= jarCount && !doesLootExist);
    }

    function checkBossLootPicked(item) {
        const [questlootGUID, sceneGUID, itemType] = item.split("_");
        const questInfo = questInfoList.find(obj => obj.m_GUID === questlootGUID);
        const questState = questInfo?.m_questElementsFlatList.find(obj => obj["@type"] === "Alkawa.Gameplay.QuestSaveData")?.m_currentState;
        const questDone = (questState === "Ended");
        const doesLootExist = lootInfoList.find(obj => obj.m_sceneGUID.toString() === sceneGUID && obj.m_type === itemType);
        return (questDone && !doesLootExist);
    }

    function checkWaveCleared(item) {
        const objectObj = getObjectFromGUID(item);
        const subComponentObj = ((objectObj?.m_frames ?? [null])[0]?.m_dataList ?? []).find(obj => obj && obj["@type"] === "Alkawa.Gameplay.GameplayElementActionSubComponent+GameplayElementActionSaveData");
        const waveCleared = (subComponentObj?.m_data ?? []).find(obj => obj["@type"] === "Alkawa.Gameplay.GameplayElementActionLogic_WaveSpawner+WaveSpawnerActionSaveData")?.m_IsWaveCleared;
        return waveCleared === true;
    }

    function checkEnemyLootPicked(item) {
        const [sceneGUID, objectGUID, itemType] = item.split("_");
        // Older saves don't record which enemy dropped the loot, so there it counts as picked up once the enemy is beaten
        const doesLootExist = lootInfoList.find(obj => obj.m_objectGUID?.toString() === objectGUID && obj.m_type === itemType);
        return (checkWaveCleared(`S${sceneGUID}_O${objectGUID}`) && !doesLootExist);
    }

    function checkIngotPicked(ingot) {
        if (ingot.startsWith("IE_")) {
            return checkIEPickedFromScene(ingot.slice(3));
        }
        else if (ingot.startsWith("Prophecy_")) {
            return checkProphecyLootPicked(ingot.slice(9));
        }
        else if (ingot.startsWith("Quest_")) {
            return checkQuestCompletion(ingot.slice(6));
        }
        else if (ingot.startsWith("Area_")) {
            // For an area's only ingot, the game's own count of ingots found there is enough
            const areaItems = worldItemCounters.find(obj => obj.key.toString() === ingot.slice(5))?.value ?? [];
            return areaItems.some(obj => obj.key === "Damascus" && obj.value > 0);
        }
        return checkChestPickedFromScene(ingot, "DamascusOre");
    }

    function checkLostWarriorXerxesPicked(item, otherSceneGUIDs) {
        // Lost Warriors drop a dog tag and a Xerxes, which stay in the loot list until they are picked up
        const [warrior, sceneGUID] = item.split("_");
        const dogTag = `QuestItem_DogTagLostWarrior_${warrior}`;
        const isDefeated = inventoryList.includes(dogTag) || lootInfoList.some(obj => obj.m_type === dogTag);
        const doesLootExist = lootInfoList.some(obj => {
            const lootSceneGUID = obj.m_sceneGUID.toString();
            // Ardashir's scene isn't known, so any Xerxes outside the other warriors' scenes counts as his
            const isSameScene = sceneGUID ? lootSceneGUID === sceneGUID : !otherSceneGUIDs.includes(lootSceneGUID);
            return obj.m_type === "CollectorToken" && isSameScene;
        });
        return isDefeated && !doesLootExist;
    }

    updateSectionData("Base - 100%", "Main Quests", (15 / 4), (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Base - 100%", "Side Quests", (20 / 9), (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Base - 100%", "Location Discovery", (1 / 3), (location, _) => {
        const locationId = parseInt(location.replace("Level_", ""));
        return unlockedLevels.includes(locationId);
    });

    updateSectionData("Base - 100%", "Abilities", (1 / 2), (ability, _) => {
        return unlockedAbilities.includes(ability);
    });

    updateSectionData("Base - 100%", "Athra Surges", (1 / 2), (surge, _) => {
        return unlockedAbilities.includes(surge);
    });

    updateSectionData("Base - 100%", "Amulets", (5 / 98), (amulet, amuletProps) => {
        return checkAndUpdateAmuletCompletion(amulet, amuletProps);
    });

    updateSectionData("Base - 100%", "Amulet Holders", (5 / 9), (holder, _) => {
        if (holder.startsWith("Prophecy_")) {
            return checkProphecyLootPicked(holder.slice(9));
        }
        return checkChestPickedFromScene(holder, "SeedOfKnowledge");
    });

    updateSectionData("Base - 100%", "Equipment Upgrades", (5 / 6), (upgrade, _) => {
        return inventoryList.includes(upgrade);
    });

    updateSectionData("Base - 100%", "Soma Flowers", (5 / 48), (petal, _) => {
        if (petal.startsWith("S")) {
            return checkChestPickedFromScene(petal, "HaomaFragment");
        }
        else if (petal.startsWith("IE_")) {
            return checkIEPickedFromScene(petal.slice(3));
        }
        else if (petal.startsWith("BossLoot_")) {
            return checkBossLootPicked(petal.slice(9));
        }
        else if (petal.startsWith("Prophecy_")) {
            return checkProphecyLootPicked(petal.slice(9));
        }
        else if (petal.startsWith("EnemyLoot_")) {
            return checkEnemyLootPicked(petal.slice(10));
        }
        return false;
    });

    updateSectionData("Base - 100%", "Memory Shards", (5 / 6), (shard, _) => {
        if (shard === "Special_VisionAbility") {
            return inventoryList.includes("GearUpgrade_VisionPackShop1");
        }
        return checkChestPickedFromScene(shard, "GearUpgrade_VisionPackChest");
    });

    updateSectionData("Base - 100%", "Skins", 1, (skin, _) => {
        return unlockedSkins.includes(skin);
    });

    updateSectionData("Base - 100%", "Lore Items", (5 / 57), (loreItem, _) => {
        return inventoryList.includes(loreItem);
    });

    updateSectionData("Divine Trials - 4%", "Trials", (7 / 44), (trial, _) => {
        return divineTrialSaveData[divineTrialList.indexOf(trial)]?.m_challengeState === "Done";
    });

    updateSectionData("Divine Trials - 4%", "Quest", (1 / 2), (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Mask of Darkness - 9%", "Side Quests", 1, (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Mask of Darkness - 9%", "Amulets", (1 / 2), (amulet, amuletProps) => {
        return checkAndUpdateAmuletCompletion(amulet, amuletProps);
    });

    updateSectionData("Mask of Darkness - 9%", "Additional Potions", (1 / 2), (potion, _) => {
        return inventoryList.includes(potion);
    });

    updateSectionData("Mask of Darkness - 9%", "Soma Flowers", (1 / 2), (flower, _) => {
        return inventoryList.includes(flower);
    });

    updateSectionData("Mask of Darkness - 9%", "Memory Fragments", (3 / 20), (fragment, _) => {
        return inventoryList.includes(fragment);
    });

    updateSectionData("Mask of Darkness - 9%", "Artaban", (1 / 2), (book, _) => {
        return inventoryList.includes(book);
    });

    updateSectionData("Essentials %", "Bosses", 0, (boss, _) => {
        // Bosses are quest GUIDs, or S<scene>_O<object> for fights that only leave a cleared wave spawner
        return boss.startsWith("S") ? checkWaveCleared(boss) : checkQuestCompletion(boss);
    });

    updateSectionData("Essentials %", "Azure Damascus Ingots", 0, (ingot, _) => {
        return checkIngotPicked(ingot);
    });

    const lostWarriorSceneGUIDs = ["1854905455", "658942742", "-2040713666", "-1349041271", "-187425267", "782466991", "-1398008499", "-1711933286"];
    updateSectionData("Essentials %", "Xerxes", 0, (xerxes, _) => {
        if (xerxes.startsWith("LostWarrior_")) {
            return checkLostWarriorXerxesPicked(xerxes.slice(12), lostWarriorSceneGUIDs);
        }
        else if (xerxes.startsWith("Quest_")) {
            return checkQuestCompletion(xerxes.slice(6));
        }
        else if (xerxes.startsWith("Shop_")) {
            // Shops keep their stock in the same way as chests
            return checkChestPickedFromScene(xerxes.slice(5), "CollectorToken");
        }
        return checkIEPickedFromScene(xerxes.slice(3));
    });

    updateSectionData("No %", "Main Quests", 0, (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("No %", "Amulets", 0, (amulet, amuletProps) => {
        return checkAndUpdateAmuletCompletion(amulet, amuletProps);
    });

    updateSectionData("No %", "Skins", 0, (skin, _) => {
        return unlockedSkins.includes(skin);
    });

    analyzer.render("Base - 100%");
}

async function loadSaveFile(file) {
    // The save is gzipped JSON after a 1074 byte header
    const saveStream = file.slice(1074).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await new Response(saveStream).text();
    const jsonObj = JSON.parse(text.substring(text.indexOf('{"m_list')).replaceAll("Infinity", "null"));
    console.info("Decoded JSON:", jsonObj);
    processJson(jsonObj);
}

async function findLastSave(files) {
    const lastSavedFolderFile = files.find(file => file.name === "lastSavedFolder.txt");
    if (!lastSavedFolderFile) {
        throw new Error("lastSavedFolder.txt not found in the selected folder.");
    }
    const saveFilePartial = `Save_${(await lastSavedFolderFile.text()).trim()}/PopSaveGameSlot`;
    const saveFile = files.find(file => file.webkitRelativePath.includes(saveFilePartial));
    if (!saveFile) {
        throw new Error(`${saveFilePartial} not found in the selected folder.`);
    }
    return saveFile;
}

async function handleSelection(input, getSaveFile) {
    const files = Array.from(input.files);
    // Lets the same save be chosen again after it changes
    input.value = "";
    if (!files.length) return;

    const errorDiv = document.getElementById("save-error");
    errorDiv.innerText = "";
    let saveFile;
    try {
        saveFile = await getSaveFile(files);
    } catch (error) {
        console.error(error);
        errorDiv.innerText = error.message;
        return;
    }
    try {
        await loadSaveFile(saveFile);
    } catch (error) {
        console.error("Error reading save file:", error);
        errorDiv.innerText = `Couldn't read ${saveFile.name}. Choose a PopSaveGameSlot .AlkSave file.`;
    }
}

window.handleChangeSaveFolder = e => handleSelection(e.target, findLastSave);
window.handleChangeSaveFile = e => handleSelection(e.target, files => files[0]);

analyzer.render("Base - 100%");
