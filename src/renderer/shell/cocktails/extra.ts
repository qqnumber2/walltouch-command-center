import type {Formula, Part} from "./types";

function drink(id:string, glass:string, parts:Part[], garnish:Part[], steps:string[], source:string, version?:string):Formula {
  return {id:"drink:"+id,glass,parts,garnish,steps,source:source.startsWith("http")?source:source.startsWith("/")?"https://www.liquor.com/recipes"+source+"/":"https://iba-world.com/iba-cocktail/"+source+"/",version};
}

const daiquiri = (syrup:string,version:string) => drink("daiquiri","Coupe",[["Light Rum","2 fl oz"],["Lime Juice","1 fl oz"],[syrup,"0.75 fl oz"]],[["Lime Peel","1 twist"]],
  ["Chill a coupe. Pour white rum, fresh lime juice and the syrup into a shaker.","Fill with ice, shake until the tin frosts and strain into the empty coupe. Finish with a lime twist."],"/daiquiri",version);

export const extra:Formula[]=[
 daiquiri("Simple Syrup","House · simple syrup"),
 daiquiri("Demerara Syrup","Demerara"),
 drink("pina-colada","Hurricane",[["Light Rum","2 fl oz"],["Cream of Coconut","1.5 fl oz"],["Pineapple Juice","1.5 fl oz"],["Lime Juice","0.5 fl oz"]],[["Pineapple Wedge","1"]],
 ["Add rum, sweetened cream of coconut, pineapple juice and fresh lime juice to a shaker with crushed ice.","Shake vigorously. Pour with the ice into a hurricane glass and add a pineapple wedge."],"/pina-colada"),
 drink("mai-tai","Old-Fashioned",[["Aged Rum","30 ml"],["Martinique Rum","30 ml"],["Curaçao","15 ml"],["Orgeat","15 ml"],["Lime Juice","30 ml"],["Simple Syrup","7.5 ml"]],[["Mint","1 sprig"],["Lime Peel","1 strip"],["Pineapple Wedge","1"]],
 ["Add aged Jamaican rum, Martinique molasses rum, orange curaçao, almond orgeat, lime juice and syrup to the shaker.","Shake with crushed ice and pour into a double rocks glass. Arrange mint, lime peel and pineapple on top."],"mai-tai"),
 drink("margarita","Cocktail",[["Tequila","50 ml"],["Triple Sec","20 ml"],["Lime Juice","15 ml"]],[["Salt","Half rim"]],
 ["Run lime along half the rim of a chilled glass and dip the damp edge in salt if desired.","Shake tequila, triple sec and lime juice with ice. Strain into the prepared glass."],"margarita","Classic"),
 drink("margarita","Old-Fashioned",[["Tequila","2 fl oz"],["Lime Juice","1 fl oz"],["Agave Nectar","0.5 fl oz"]],[],
 ["Shake blanco tequila, lime juice and agave nectar with ice until cold.","Strain over fresh ice in a rocks glass."],"/tommys-margarita","Tommy’s"),
 drink("paloma","Highball",[["Tequila","50 ml"],["Lime Juice","5 ml"],["Salt","1 pinch"],["Grapefruit Soda","100 ml"]],[["Lime Slice","1"]],
 ["Combine tequila, lime juice and salt in a tall glass. Stir to dissolve the salt.","Add ice, slowly pour in pink grapefruit soda and stir gently. Finish with lime."],"paloma"),
 drink("tequila-sunrise","Highball",[["Tequila","45 ml"],["Orange Juice","90 ml"],["Grenadine","15 ml"]],[["Orange Slice","½"]],
 ["Fill the glass with ice and pour in tequila and fresh orange juice.","Slowly pour grenadine down the inside of the glass. Let it settle without stirring. Garnish with orange."],"tequila-sunrise"),
 drink("espresso-martini","Cocktail",[["Vodka","50 ml"],["Coffee Liqueur","30 ml"],["Simple Syrup","10 ml"],["Espresso","1 shot"]],[["Coffee Beans","3"]],
 ["Brew a strong espresso. Combine it with vodka, coffee liqueur and syrup in a shaker.","Add ice and shake hard to build a foam. Fine-strain into a chilled cocktail glass and float the beans on top."],"espresso-martini"),
 drink("moscow-mule","Mule mug",[["Vodka","45 ml"],["Ginger Beer","120 ml"],["Lime Juice","10 ml"]],[["Lime Slice","1"]],
 ["Fill a mug with ice. Add vodka and fresh lime juice.","Top with ginger beer, stir gently and tuck a lime slice against the rim."],"moscow-mule"),
 drink("aperol-spritz","Wine glass",[["Prosecco","90 ml"],["Aperol","60 ml"],["Club Soda","1 splash"]],[["Orange Slice","1"]],
 ["Fill a large wine glass with ice, then add Prosecco and Aperol.","Add soda, stir once from the bottom and slide in the orange slice."],"spritz"),
 drink("gimlet","Coupe",[["Gin","2.5 fl oz"],["Lime Juice","0.5 fl oz"],["Simple Syrup","0.5 fl oz"]],[["Lime Slice","1 wheel"]],
 ["Add gin, fresh lime juice and simple syrup to a shaker full of ice.","Shake until cold, strain into a chilled coupe and add a lime wheel."],"/gimlet"),
 drink("amaretto-sour","Old-Fashioned",[["Amaretto","1.5 fl oz"],["Bourbon","0.75 fl oz"],["Lemon Juice","1 fl oz"],["Rich Simple Syrup","1 tsp"],["Egg White","0.5 fl oz"]],[["Lemon Twist","1"],["Brandied Cherry","2"]],
 ["Shake amaretto, cask-strength bourbon, lemon juice, rich syrup and pasteurized egg white without ice for 15 seconds.","Add ice and shake again until cold. Strain over fresh ice and garnish with lemon and cherries."],"/amaretto-sour"),
 drink("carajillo","Old-Fashioned",[["Licor 43","50 ml"],["Espresso","1 shot"]],[],
 ["Pour Licor 43 into a rocks glass over ice.","Brew a shot of espresso and pour it slowly over the liqueur. Stir just before drinking."],"https://licor43.com/cocktails/carajillo-43/")
];
